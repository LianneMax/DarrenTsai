/**
 * The booking prequal, run against the real public/booking-chooser.js and the
 * real public/service-area.js with the real service-area policy.
 *
 * WHY THIS FILE EXISTS. Decided with Darren on 15 Oct 2026: only a licensed-
 * state lead can book, and the site does the qualifying. Every booking and
 * Call button goes through this flow, so these are the details that must not
 * quietly come undone:
 *
 *  - Unsupported states continue through the existing four steps. Only after
 *    final privacy-acknowledged submission and a saved Sheet-only receipt do
 *    they reach the out-of-market page. Non-state knockouts still decline.
 *  - The calendar appears only after /api/lead confirms receipt, with a Google frame and a safe new-tab fallback.
 *  - generate_lead fires once, for a confirmed qualified lead, with no PII.
 *  - an unverified iframe message never reports meeting_booked.
 *
 * The source is loaded once for the file rather than per test, because its
 * message listener is registered at evaluation: re-evaluating per test would
 * stack listeners and make one posted message look like several bookings.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { prequalPasses } from '../src/utils/serviceArea';

const REQUEST_SOURCE = readFileSync(resolve(__dirname, '../public/lead-request.js'), 'utf8');
const SOURCE = readFileSync(resolve(__dirname, '../public/booking-chooser.js'), 'utf8');
const AREA = readFileSync(resolve(__dirname, '../public/service-area.js'), 'utf8');
const COMPLIANCE = readFileSync(resolve(__dirname, '../public/compliance.js'), 'utf8');
const POLICY = JSON.parse(readFileSync(resolve(__dirname, '../public/service-area-policy.json'), 'utf8'));
const TEST_URL = 'https://calendar.google.com/calendar/appointments/schedules/test?gv=true';

type Booking = { open: () => void; close: () => void; mount: (el: Element) => void; afterSubmit: (el: Element) => void; calendar: (el: Element, lead: object) => boolean; identify: (l: { name?: string; email?: string }) => void };

let booking: Booking;
let track: ReturnType<typeof vi.fn>;
let leadFetch: ReturnType<typeof vi.fn>;
let assign: ReturnType<typeof vi.fn>;

const card = () => document.querySelector('.dt-book-card') as HTMLElement;
const tap = (q: string, value: string) => (card().querySelector(`[data-q="${q}"] [data-value="${value}"]`) as HTMLButtonElement).click();
const next = () => (card().querySelector('.dt-book-next') as HTMLButtonElement).click();
const errText = () => card().querySelector('.dt-book-err')?.textContent ?? '';
const flush = () => new Promise((r) => setTimeout(r, 0));

function pickState(code: string) {
  const sel = card().querySelector('[data-book="state"]') as HTMLSelectElement;
  sel.value = code;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

function selectGoal(value: string) {
  tap('bookingGoal', value);
  if (value === 'not-sure') {
    const note = card().querySelector('textarea') as HTMLTextAreaElement;
    note.value = 'I want to compare refinancing with using my equity.'; note.dispatchEvent(new Event('input'));
  }
  next();
}

function passSteps(use = 'primary', state = 'CA', goal = 'equity') {
  selectGoal(goal);
  if (card().querySelector('[data-q="propertyUse"]')) tap('propertyUse', use);
  pickState(state);
  next();
  tap('propertyType', 'single-family-condo');

  next();
  tap('mortgageCurrent', 'yes');
  tap('recentBankruptcyForeclosure', 'no');
  next();
}

function fillContact({ privacy = true, message = '' } = {}) {
  const form = card().querySelector('form') as HTMLFormElement;
  (form.elements.namedItem('firstName') as HTMLInputElement).value = 'Ada';
  (form.elements.namedItem('lastName') as HTMLInputElement).value = 'Lovelace';
  (form.elements.namedItem('email') as HTMLInputElement).value = 'ada@example.com';
  (form.elements.namedItem('phone') as HTMLInputElement).value = '7145550123';
  (form.elements.namedItem('privacy') as HTMLInputElement).checked = privacy;
  const note = form.elements.namedItem('message') as HTMLTextAreaElement | null;
  if (note) note.value = message;
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  form.dispatchEvent(new Event('submit', { cancelable: true }));
}

const leadBody = () => JSON.parse(String(leadFetch.mock.calls[0][1].body));

beforeAll(async () => {
  // The policy fetch service-area.js makes on load, answered with the real file.
  (window as unknown as { fetch: unknown }).fetch = vi.fn((url: string) => {
    if (url === '/service-area-policy.json') return Promise.resolve({ ok: true, json: () => Promise.resolve(POLICY) });
    return leadFetch(url, ...([] as unknown[]));
  });
  new Function(AREA)();
  await flush();
  await flush();
  new Function(SOURCE.replace(/var BOOKING_URL = '[^']*'/, `var BOOKING_URL = '${TEST_URL}'`))();
  booking = (window as unknown as { DTBooking: Booking }).DTBooking;
});

beforeEach(() => {
  delete window.DTLead; sessionStorage.clear(); new Function(REQUEST_SOURCE)();
  booking.close();
  booking.identify({});
  document.body.innerHTML = '';
  document.querySelectorAll('script[src*="MeetingsEmbed"]').forEach((s) => s.remove());
  track = vi.fn();
  (window as unknown as { DT: unknown }).DT = { track, milestone: vi.fn(), attr: () => ({ utm_source: 'youtube', pageUri: 'https://realdarrentsai.com/' }) };
  leadFetch = vi.fn((_url, init) => Promise.resolve(new Response(JSON.stringify({ok:true,receipt:'saved',submissionId:JSON.parse(init.body).submissionId}))));
  (window as unknown as { fetch: unknown }).fetch = (url: string, opts: unknown) => leadFetch(url, opts);
  assign = vi.fn();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, pathname: '/', assign } });
});

describe('one config spot for the calendar', () => {
  it('names the supplied Google appointment schedule in one setting', () => {
    expect(SOURCE.match(/var BOOKING_URL = /g)).toHaveLength(1);
    expect(SOURCE).toContain('https://calendar.google.com/calendar/appointments/schedules/');
    expect(SOURCE).not.toContain('MeetingsEmbedCode.js');
  });

  it('has nothing of Calendly left in it', () => {
    // Comments stripped: why Calendly went is deliberately explained there.
    const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code.toLowerCase()).not.toContain('calendly');
  });

  it('records the v6 SMS wording, word for word with compliance.js', () => {
    // The full 10DLC guard is in booking-copy.test.tsx; this pins the version.
    const pieces = ['SMS_TERMS', 'SMS_INFO_LABEL', 'SMS_MARKETING_LABEL'].map(name => SOURCE.match(new RegExp(`var ${name} = '([^']+)'`))![1]);
    expect(COMPLIANCE).toContain(`${pieces[1]} ${pieces[0]}`);
    expect(COMPLIANCE).toContain(`${pieces[2]} ${pieces[0]}`);
    expect(SOURCE).toContain("SMS_CONSENT_VERSION = '2026-11-01-v6'");
  });
});

describe('step 1: property', () => {
  it('asks the goal first, then use, state and type', () => {
    booking.open();
    expect(card().querySelector('[data-q="bookingGoal"]')).not.toBeNull();
    expect(card().querySelector('[data-q="propertyUse"]')).toBeNull();
    tap('bookingGoal', 'equity');
    expect(card().querySelector('[data-book="state"]')).toBeNull();
    next();
    expect(card().querySelector('[data-q="propertyUse"]')).not.toBeNull();
    expect(card().querySelector('[data-book="state"]')).not.toBeNull();
    expect(card().querySelector('[data-q="propertyType"]')).toBeNull();
    expect(card().querySelector('input[name="email"]')).toBeNull();
    expect(card().querySelector('a[href^="tel:"]')).toBeNull();
  });

  it('keeps the visitor on the step until all three are answered', () => {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'primary');
    next();
    expect(errText()).toMatch(/answer each question/);
    expect(card().querySelector('[data-q="mortgageCurrent"]')).toBeNull();
  });

  it('keeps an unsupported primary-home state in the same four-step flow without posting', () => {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'primary');
    pickState('NY');
    next();
    expect(assign).not.toHaveBeenCalled();
    expect(card().querySelector('[data-q="propertyType"]')).not.toBeNull();
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('lets an unsupported rental state reach the property-type question', () => {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'investment');
    pickState('NY');
    next();
    expect(assign).not.toHaveBeenCalled();
    expect(card().querySelector('[data-q="propertyType"]')).not.toBeNull();
  });

  it('declines mobile homes and land with no calendar and no phone number', () => {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'primary');
    pickState('CA');
    next();
    tap('propertyType', 'mobile-land');
    next();
    expect(card().textContent).toMatch(/mobile homes or land/);
    expect(card().querySelector('a[href^="tel:"]')).toBeNull();
    expect(card().querySelector('.dt-book-frame iframe')).toBeNull();
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('offers primary, second home and rental (policy v3)', () => {
    booking.open();
    selectGoal('equity');
    const values = [...card().querySelectorAll('[data-q="propertyUse"] [data-value]')].map((b) => b.getAttribute('data-value'));
    expect(values).toEqual(['primary', 'second-home', 'investment']);
  });

  it('lets a second home in a licensed state through to the knockouts', () => {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'second-home');
    pickState('HI');
    next();
    tap('propertyType', 'single-family-condo');
    next();
    expect(card().querySelector('[data-q="mortgageCurrent"]')).not.toBeNull();
  });

  it('defers a second-home state decision until final submission', () => {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'second-home');
    pickState('NV');
    next();
    expect(assign).not.toHaveBeenCalled();
    expect(card().querySelector('[data-q="propertyType"]')).not.toBeNull();
    expect(leadFetch).not.toHaveBeenCalled();
  });
});

describe('step 1: the goal decides the property question (policy v3)', () => {
  const qText = () => card().textContent ?? '';
  const uses = () => [...card().querySelectorAll('[data-q="propertyUse"] [data-value]')].map((b) => b.getAttribute('data-value'));

  it('equity asks about the home being borrowed against, with primary, second home or rental', () => {
    booking.open();
    selectGoal('equity');
    expect(qText()).toContain('Where is the home you’re borrowing against?');
    expect(uses()).toEqual(['primary', 'second-home', 'investment']);
    expect(qText()).not.toMatch(/not your current residence|where.*cash/i);
  });

  it('DSCR and commercial ask only where the investment property is', () => {
    for (const goal of ['dscr', 'commercial']) {
      booking.open();
      selectGoal(goal);
      expect(card().querySelector('[data-q="propertyUse"]')).toBeNull();
      expect(qText()).toMatch(goal === 'dscr' ? /Where is the investment property\?/ : /Where is the property\?/);
      booking.close();
      booking.identify({});
    }
  });

  it('own-home and not-sure ask primary or second home only', () => {
    for (const goal of ['own-home', 'not-sure']) {
      booking.open();
      selectGoal(goal);
      expect(uses()).toEqual(['primary', 'second-home']);
      booking.close();
      booking.identify({});
    }
  });

  it('requires a nonblank explanation for not-sure, and hides it for another goal', () => {
    booking.open(); tap('bookingGoal', 'not-sure'); next();
    expect(errText()).toContain('tell Darren');
    const note = card().querySelector('textarea') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(note);
    note.value = '   '; note.dispatchEvent(new Event('input')); next();
    expect(errText()).toContain('tell Darren');
    expect(leadFetch).not.toHaveBeenCalled();
    selectGoal('equity'); expect(card().querySelector('textarea')).toBeNull();
  });

  it('flags commercial and not-sure for Darren, and posts the goal', async () => {
    booking.open();
    passSteps('primary', 'CA', 'not-sure');
    fillContact();
    await flush();
    expect(leadBody()).toMatchObject({ bookingGoal: 'not-sure', reviewFlag: 'Yes', message: 'I want to compare refinancing with using my equity.' });
  });
});

describe('step 2: the two knockouts', () => {
  function toStep2() {
    booking.open();
    selectGoal('equity');
    tap('propertyUse', 'primary');
    pickState('CA');
    next();
    tap('propertyType', '2-4-units');
    next();
  }

  it('declines a mortgage that is not current', () => {
    toStep2();
    tap('mortgageCurrent', 'no');
    tap('recentBankruptcyForeclosure', 'no');
    next();
    expect(card().textContent).toMatch(/not the right next step/);
    expect(card().querySelector('a[href^="tel:"]')).toBeNull();
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('declines a bankruptcy or foreclosure in the last 4 years', () => {
    toStep2();
    tap('mortgageCurrent', 'yes');
    tap('recentBankruptcyForeclosure', 'yes');
    next();
    expect(card().textContent).toMatch(/not the right next step/);
    expect(track).toHaveBeenCalledWith('booking_prequal_declined', { reason: 'bankruptcy-foreclosure', page_path: '/' });
  });

  it('lets a buyer with no mortgage through', () => {
    toStep2();
    tap('mortgageCurrent', 'no-mortgage');
    tap('recentBankruptcyForeclosure', 'no');
    next();
    expect(card().querySelector('form')).not.toBeNull();
  });
});

describe('step 3: save the lead, then the calendar', () => {
  it('retains an optional plain-text inquiry note in the existing final contact step', async () => {
    booking.open(); passSteps(); fillContact({message:'Please compare my options.'}); await flush();
    expect(leadFetch).toHaveBeenCalledTimes(1);
    expect(leadBody().message).toBe('Please compare my options.');
  });
  it('rejects a programmatically overlong note before sending', async () => {
    booking.open(); passSteps(); fillContact({message:'x'.repeat(2001)}); await flush();
    expect(errText()).toContain('2,000'); expect(leadFetch).not.toHaveBeenCalled();
  });
  it('requires the privacy acknowledgment and posts nothing without it', async () => {
    booking.open();
    passSteps();
    fillContact({ privacy: false });
    expect(card().textContent).not.toContain('Text messages (optional)');
    expect(card().querySelector('input[name="smsInfo"]')).not.toBeNull();
    expect(card().querySelector('input[name="smsMarketing"]')).not.toBeNull();
    await flush();
    expect(errText()).toMatch(/Privacy Policy/);
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('posts the prequal answers, consent evidence and attribution as booking-prequal', async () => {
    booking.open();
    passSteps();
    fillContact();
    await flush();
    expect(leadFetch).toHaveBeenCalledTimes(1);
    expect(leadFetch.mock.calls[0][0]).toBe('/api/lead');
    expect(leadBody()).toMatchObject({
      formId: 'booking-prequal', source: 'home-equity', email: 'ada@example.com',
      bookingGoal: 'equity', reviewFlag: '',
      propertyUse: 'primary', propertyState: 'CA', state: 'CA', propertyType: 'single-family-condo',
      mortgageCurrent: 'yes', recentBankruptcyForeclosure: 'no', privacyAcknowledged: true,
      smsInformationalConsent: false, smsMarketingConsent: false, serviceAreaVersion: POLICY.version,
      utm_source: 'youtube',
    });
    expect(prequalPasses(leadBody())).toBe(true);
  });

  it('shows the calendar only after a confirmed receipt, with a safe fallback and no PII in its URL', async () => {
    let resolveLead: (v: unknown) => void = () => {};
    leadFetch = vi.fn(() => new Promise((r) => { resolveLead = r; }));
    booking.open();
    passSteps();
    fillContact();
    await flush();
    expect(card().querySelector('.dt-book-frame iframe')).toBeNull();
    resolveLead(new Response(JSON.stringify({ok:true,receipt:'saved',submissionId:leadBody().submissionId})));
    await flush();
    await flush();
    const container = card().querySelector('.dt-book-frame iframe')!;
    const src = container.getAttribute('src')!;
    expect(src).toBe(TEST_URL);
    expect(src).not.toMatch(/Ada|Lovelace|ada|firstname|lastname|email/);
    expect(container.getAttribute('title')).toBe('Book a 15-minute Equity Strategy call with Darren Tsai');
    expect(card().querySelector('.dt-book-calendar-link')?.getAttribute('href')).toBe(TEST_URL);
    expect(document.querySelector('script[src*="MeetingsEmbedCode.js"]')).toBeNull();
    expect(card().querySelector('a[href^="tel:"]')).not.toBeNull();
  });

  // Audit item 6 (31 Oct QA review): the equity request books the
  // 15-minute Equity Strategy call; the same calendar for any other goal is a plain
  // 15-minute call, never an equity strategy call, and nothing says "qualification".
  it.each([
    ['equity', 'primary', '15-minute Equity Strategy call'],
    ['dscr', 'investment', '15-minute call'],
    ['own-home', 'primary', '15-minute call'],
  ])('names the %s call "%s" in the header, the calendar and its title', async (goal, use, name) => {
    booking.open();
    tap('bookingGoal', goal);
    expect(card().querySelector('.dt-book-duration')?.textContent).toBe(name);
    passSteps(use, 'CA', goal);
    fillContact();
    await flush();
    await flush();
    expect(card().querySelector('.dt-book-sub')?.textContent).toBe(`Your request is saved. Choose a time for your ${name} with Darren.`);
    expect(card().querySelector('.dt-book-frame iframe')?.getAttribute('title')).toBe(`Book a ${name} with Darren Tsai`);
    expect(card().textContent).not.toMatch(/qualification/i);
  });

  it('fires generate_lead once, with no PII before consent, then booking_page_shown', async () => {
    booking.open();
    passSteps();
    fillContact();
    await flush();
    await flush();
    const events = track.mock.calls.map((c) => c[0]);
    expect(events.filter((e) => e === 'generate_lead')).toHaveLength(1);
    expect(events).toContain('booking_page_shown');
    const lead = track.mock.calls.find((c) => c[0] === 'generate_lead')![1];
    expect(lead).toMatchObject({ lead_source: 'home-equity', form_id: 'booking-prequal', page_path: '/' });
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/ada|Lovelace|7145550123/i);
  });

  it('attaches user_data for enhanced conversions only when DT.userData returns it (after consent)', async () => {
    const userData = vi.fn(() => ({ email: 'ada@example.com', phone_number: '+17145550123' }));
    (window as unknown as { DT: unknown }).DT = { track, attr: () => ({}), userData };
    booking.open();
    passSteps();
    fillContact();
    await flush();
    await flush();
    expect(userData).toHaveBeenCalledWith(expect.objectContaining({ email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' }));
    const lead = track.mock.calls.find((c) => c[0] === 'generate_lead')![1];
    expect(lead).toMatchObject({ lead_source: 'home-equity', form_id: 'booking-prequal', page_path: '/', user_data: { email: 'ada@example.com', phone_number: '+17145550123' } });
    // Only generate_lead carries it.
    for (const [event, params] of track.mock.calls) if (event !== 'generate_lead') expect(JSON.stringify(params)).not.toContain('ada@');
  });

  it('shows no calendar when the server refuses the answers', async () => {
    leadFetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({field:'prequal'}), {status:422})));
    booking.open();
    passSteps();
    fillContact();
    await flush();
    await flush();
    expect(card().querySelector('.dt-book-frame iframe')).toBeNull();
    expect(card().querySelector('a[href^="tel:"]')).toBeNull();
    expect(track.mock.calls.map((c) => c[0])).not.toContain('generate_lead');
  });

  it('stays on the form if an old endpoint refuses a state without a saved receipt', async () => {
    leadFetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({field:'propertyState'}), {status:422})));
    booking.open();
    passSteps();
    fillContact();
    await flush();
    await flush();
    expect(assign).not.toHaveBeenCalled();
    expect(errText()).toMatch(/couldn’t record/);
  });

  it('shows no calendar for an uncertain receipt and offers a safe same-inquiry retry', async () => {
    leadFetch = vi.fn(() => Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({}) }));
    booking.open();
    passSteps();
    fillContact();
    await flush();
    await flush();
    expect(card().querySelector('.dt-book-frame iframe')).toBeNull();
    expect(card().textContent).toMatch(/retry here with the same details/i);
    expect(card().textContent).not.toMatch(/your details reached Darren/);
  });

  it('prefills the contact step from an earlier form', () => {
    booking.identify({ name: 'Ada Lovelace', email: 'ada@example.com' });
    booking.open();
    passSteps();
    const form = card().querySelector('form') as HTMLFormElement;
    expect((form.elements.namedItem('firstName') as HTMLInputElement).value).toBe('Ada');
    expect((form.elements.namedItem('email') as HTMLInputElement).value).toBe('ada@example.com');
  });
});

describe('PII-free validation and policy observations', () => {
  it('observes an invalid goal without posting or sending the error text', () => {
    booking.open(); next();
    expect(window.DT?.milestone).toHaveBeenCalledWith('form_error', {form_id:'booking-prequal',error_code:'validation',field_category:'property'});
    expect(leadFetch).not.toHaveBeenCalled();
  });
  it('does not observe a policy exit before an unsupported inquiry is deliberately saved', () => {
    booking.open(); selectGoal('equity'); tap('propertyUse','primary'); pickState('NY'); next();
    expect(window.DT?.milestone).not.toHaveBeenCalledWith('form_error', expect.objectContaining({error_code:'policy_exit'}));
    expect(assign).not.toHaveBeenCalled(); expect(leadFetch).not.toHaveBeenCalled();
  });
});

describe('Google booking conversion truth', () => {
  it('never reports a booking from an iframe load or an unverified message', () => {
    for (const origin of ['https://calendar.google.com', 'https://meetings.hubspot.com', 'https://meetings-na2.hubspot.com', 'https://evil.example']) {
      window.dispatchEvent(new MessageEvent('message', { data: { meetingBookSucceeded: true }, origin }));
    }
    expect(track.mock.calls.map((c) => c[0])).not.toContain('meeting_booked');
  });
});

describe('the panel', () => {
  it('reuses the inline journey when a visitor clicks Book a Call on /book/', () => {
    Object.defineProperty(window,'location',{configurable:true,value:{...window.location,pathname:'/book/'}});
    const mount=document.createElement('main'); mount.id='dt-book-mount'; document.body.appendChild(mount); booking.mount(mount);
    tap('bookingGoal','equity'); next(); pickState('CA');
    booking.open();
    expect(document.querySelector('.dt-book-overlay')).toBeNull();
    expect((card().querySelector('[data-book="state"]') as HTMLSelectElement).value).toBe('CA');
  });
  it('returns mobile drawer launches to the visible menu control', () => {
    document.body.innerHTML='<button class="nav-hamburger">Open menu</button><div class="nav-mobile-menu"><button id="drawer-book">Book a Call</button></div>';
    (document.querySelector('#drawer-book') as HTMLButtonElement).focus();
    booking.open(); booking.close();
    expect(document.activeElement).toBe(document.querySelector('.nav-hamburger'));
  });
  it('retains the current stage and answers after close and reopen, and restores the trigger focus', () => {
    const trigger = document.createElement('button'); document.body.appendChild(trigger); trigger.focus();
    booking.open(); selectGoal('equity'); pickState('CA'); tap('propertyUse', 'primary');
    booking.close();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.classList.contains('dt-booking-open')).toBe(false);
    booking.open();
    expect((card().querySelector('[data-book="state"]') as HTMLSelectElement).value).toBe('CA');
    expect(card().querySelector('[data-q="propertyUse"] [data-value="primary"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.classList.contains('dt-booking-open')).toBe(true);
  });

  it('preserves contact details and consent choices when going back, without posting', () => {
    booking.open(); passSteps();
    const form = card().querySelector('form') as HTMLFormElement;
    for (const [key,value] of Object.entries({firstName:'Ada',lastName:'Lovelace',email:'ada@example.com',phone:'7145550123'})) (form.elements.namedItem(key) as HTMLInputElement).value=value;
    form.dispatchEvent(new Event('submit',{cancelable:true}));
    (form.elements.namedItem('smsInfo') as HTMLInputElement).checked=true;
    (card().querySelector('.dt-book-back') as HTMLButtonElement).click();
    expect((form.elements.namedItem('email') as HTMLInputElement).value).toBe('ada@example.com');
    expect((card().querySelector('.dt-book-contact-details') as HTMLElement).hidden).toBe(false);
    form.dispatchEvent(new Event('submit',{cancelable:true}));
    expect((form.elements.namedItem('smsInfo') as HTMLInputElement).checked).toBe(true);
    expect((form.elements.namedItem('smsMarketing') as HTMLInputElement).checked).toBe(false);
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('invalidates later stages when a property answer changes', () => {
    booking.open(); passSteps();
    (card().querySelector('[data-stage="1"]') as HTMLButtonElement).click();
    pickState('NY');
    expect((card().querySelector('[data-stage="2"]') as HTMLButtonElement).disabled).toBe(true);
    next();
    expect(assign).not.toHaveBeenCalled();
    expect(card().querySelector('[data-q="propertyType"]')).not.toBeNull();
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('blocks duplicate submission and stage changes while saving, including after reopening', async () => {
    leadFetch=vi.fn(()=>new Promise(()=>{}));
    booking.open(); passSteps(); fillContact();
    const form=card().querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit',{cancelable:true}));
    expect(leadFetch).toHaveBeenCalledTimes(1);
    expect([...card().querySelectorAll('.dt-book-progress button')].every(b=>(b as HTMLButtonElement).disabled)).toBe(true);
    booking.close(); booking.open();
    expect((card().querySelector('.dt-book-next') as HTMLButtonElement).disabled).toBe(true);
    expect(card().querySelector('iframe')).toBeNull();
  });

  it('returns to the editable email field on a definitive server email rejection', async () => {
    leadFetch=vi.fn(()=>Promise.resolve(new Response(JSON.stringify({field:'email',message:'Email domain does not exist.'}), {status:422})));
    booking.open(); passSteps(); fillContact(); await flush(); await flush();
    const email=card().querySelector('[name="email"]') as HTMLInputElement;
    expect(document.activeElement).toBe(email);
    expect(email.closest('[hidden]')).toBeNull();
    expect(email.value).toBe('ada@example.com');
    expect(errText()).toBe('Email domain does not exist.');
    expect(card().querySelector('iframe')).toBeNull();
  });

  it('does not send a guidance note after switching to a known goal', async () => {
    booking.open(); tap('bookingGoal','not-sure');
    const note=card().querySelector('textarea') as HTMLTextAreaElement;
    note.value='A private question'; note.dispatchEvent(new Event('input'));
    passSteps(); fillContact(); await flush();
    expect(leadBody().message).toBeUndefined();
  });

  it('closes on Escape and does not stack a second copy', () => {
    booking.open();
    booking.open();
    expect(document.querySelectorAll('.dt-book-overlay')).toHaveLength(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.dt-book-overlay')?.classList.contains('dt-open')).toBeFalsy();
  });

  it('mounts inline for /book/, where the Call button is exempt from the tel: redirect', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    booking.mount(host);
    expect(host.classList.contains('dt-book-inline')).toBe(true);
    expect(host.querySelector('[data-q="bookingGoal"]')).not.toBeNull();
    expect(AREA).toContain(".closest('.dt-book-overlay, .dt-book-inline')");
  });
});

describe('contact checks (16 Oct 2026)', () => {
  function toContact() {
    booking.open();
    passSteps();
    return card().querySelector('form') as HTMLFormElement;
  }
  const field = (form: HTMLFormElement, name: string) => form.elements.namedItem(name) as HTMLInputElement;

  it('formats the phone as a US number while it is typed', () => {
    const form = toContact();
    const phone = field(form, 'phone');
    for (const [typed, shown] of [['714', '714'], ['7145', '(714) 5'], ['7145550123', '(714) 555-0123'], ['17145550123', '(714) 555-0123'], ['+1 (714) 555-0123 99', '(714) 555-0123']]) {
      phone.value = typed;
      phone.dispatchEvent(new Event('input', { bubbles: true }));
      expect(phone.value, typed).toBe(shown);
    }
    expect(phone.getAttribute('inputmode')).toBe('tel');
  });

  it.each(['7141110123', '1234567890', '9115550123', '71455501'])('refuses %s as not a US number and posts nothing', async (typed) => {
    const form = toContact();
    field(form, 'firstName').value = 'Ada'; field(form, 'lastName').value = 'Lovelace';
    field(form, 'email').value = 'ada@example.com'; field(form, 'phone').value = typed;
    field(form, 'privacy').checked = true;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(errText()).toBe('Please enter a valid US phone number.');
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it.each(['ada', 'ada@example', 'ada@example.c', 'ada @example.com'])('refuses the email %s and posts nothing', async (email) => {
    const form = toContact();
    field(form, 'firstName').value = 'Ada'; field(form, 'lastName').value = 'Lovelace';
    field(form, 'email').value = email; field(form, 'phone').value = '(714) 555-0123';
    field(form, 'privacy').checked = true;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(errText()).toBe('Please enter a valid email address.');
    expect(leadFetch).not.toHaveBeenCalled();
  });

  it('posts the formatted number', async () => {
    const form = toContact();
    field(form, 'firstName').value = 'Ada'; field(form, 'lastName').value = 'Lovelace';
    field(form, 'email').value = 'ada@example.com';
    const phone = field(form, 'phone');
    phone.value = '7145550123'; phone.dispatchEvent(new Event('input', { bubbles: true }));
    field(form, 'privacy').checked = true;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(leadBody().phone).toBe('(714) 555-0123');
  });
});


describe('acknowledged unsupported inquiry capture', () => {
  it.each([['primary','CO','equity','/out-of-market-primary/#recorded'], ['investment','NY','dscr','/out-of-market-dscr/#recorded']])('records %s in %s before the unsupported page', async (use,state,goal,destination) => {
    let finish: (response:Response) => void = () => {};
    leadFetch = vi.fn(() => new Promise<Response>(resolve => { finish=resolve; }));
    booking.open(); passSteps(use,state,goal);
    expect([...card().querySelectorAll('.dt-book-progress strong')].map(n=>n.textContent)).toEqual(['Your goal','Your property','Your details','Pick a time']);
    expect(assign).not.toHaveBeenCalled(); expect(leadFetch).not.toHaveBeenCalled();
    fillContact(); await flush();
    expect(leadBody()).toMatchObject({propertyUse:use,propertyState:state,privacyAcknowledged:true,serviceAreaResult:'out-of-market'});
    expect(assign).not.toHaveBeenCalled(); expect(card().querySelector('iframe')).toBeNull();
    finish(new Response(JSON.stringify({ok:true,receipt:'saved',submissionId:leadBody().submissionId,disposition:'sheet-only'})));
    await flush(); await flush();
    expect(assign).toHaveBeenCalledWith(destination);
    expect(card().querySelector('iframe')).toBeNull(); expect(card().querySelector('a[href^="tel:"]')).toBeNull();
    expect(track.mock.calls.map(c=>c[0])).not.toContain('generate_lead');
    expect(track.mock.calls.map(c=>c[0])).not.toContain('booking_page_shown');
  });
  // 22 Oct (Max): outside the service area a failed knockout continues to the
  // details step and is recorded Sheet-only; inside it, the knockout declines.
  const KNOCKOUTS=[['propertyType','mobile-land'],['mortgageCurrent','no'],['recentBankruptcyForeclosure','yes']];
  const walk=(state:string,q:string,v:string)=>{ selectGoal('equity'); tap('propertyUse','primary'); pickState(state); next();
    tap('propertyType', q==='propertyType'?v:'single-family-condo'); next(); if (!card().querySelector('[data-q="mortgageCurrent"]')) return;
    tap('mortgageCurrent', q==='mortgageCurrent'?v:'yes'); tap('recentBankruptcyForeclosure', q==='recentBankruptcyForeclosure'?v:'no'); next(); };
  it.each(KNOCKOUTS)('records an outside-area visitor whose %s is %s', async (q,v) => {
    leadFetch=vi.fn((_url,init)=>Promise.resolve(new Response(JSON.stringify({ok:true,receipt:'saved',submissionId:JSON.parse(init.body).submissionId,disposition:'sheet-only'}))));
    booking.open(); walk('CO',q,v); fillContact(); await flush(); await flush();
    expect(leadBody()).toMatchObject({[q]:v,propertyState:'CO',serviceAreaResult:'out-of-market'});
    expect(assign).toHaveBeenCalledWith('/out-of-market-primary/#recorded'); expect(card().querySelector('iframe')).toBeNull();
  });
  it.each(KNOCKOUTS)('still declines an in-area visitor whose %s is %s, posting nothing', async (q,v) => {
    booking.open(); walk('CA',q,v); await flush();
    expect(card().querySelector('form')).toBeNull(); expect(leadFetch).not.toHaveBeenCalled(); expect(assign).not.toHaveBeenCalled();
    expect(track.mock.calls.map(c=>c[0])).toContain('booking_prequal_declined');
  });
  it('never sends an unsupported inquiry by checking privacy alone', async () => {
    booking.open(); passSteps('primary','CO'); fillContact({privacy:false}); await flush();
    const privacy=card().querySelector('[name="privacy"]') as HTMLInputElement;
    privacy.checked=true; privacy.dispatchEvent(new Event('change',{bubbles:true}));
    await flush(); expect(leadFetch).not.toHaveBeenCalled(); expect(assign).not.toHaveBeenCalled();
  });
  it.each([{}, {disposition:'sheet-only',submissionId:'wrong'}])('rejects an incomplete or mismatched unsupported receipt: %j', async fields => {
    leadFetch=vi.fn((_url,init)=>Promise.resolve(new Response(JSON.stringify({ok:true,receipt:'saved',submissionId:JSON.parse(init.body).submissionId,...fields}))));
    booking.open(); passSteps('primary','CO'); fillContact(); await flush(); await flush();
    expect(assign).not.toHaveBeenCalled(); expect(card().querySelector('iframe')).toBeNull();
    expect(errText()).toMatch(/confirm/); expect(track.mock.calls.map(c=>c[0])).not.toContain('generate_lead');
  });
  it('uses the same inquiry identity when a Sheet-only confirmation times out', async () => {
    leadFetch=vi.fn((_url,init)=>Promise.resolve(new Response(JSON.stringify(leadFetch.mock.calls.length===1 ? {} : {ok:true,receipt:'saved',submissionId:JSON.parse(init.body).submissionId,disposition:'sheet-only'}), {status:leadFetch.mock.calls.length===1?502:200})));
    booking.open(); passSteps('primary','CO'); fillContact(); await flush(); await flush();
    const first=String(leadFetch.mock.calls[0][1].body); expect(assign).not.toHaveBeenCalled();
    next(); await flush(); await flush();
    expect(String(leadFetch.mock.calls[1][1].body)).toBe(first); expect(assign).toHaveBeenCalledWith('/out-of-market-primary/#recorded');
  });
  it('keeps investment coverage in CO and loads the calendar only after saving', async () => {
    booking.open(); passSteps('investment','CO','dscr'); fillContact(); await flush(); await flush();
    expect(leadBody().serviceAreaResult).toBe('supported'); expect(assign).not.toHaveBeenCalled();
    expect(card().querySelector('iframe')).not.toBeNull(); expect(track.mock.calls.filter(c=>c[0]==='generate_lead')).toHaveLength(1);
    expect(card().querySelector('.dt-book-calendar-status')?.textContent).toBe('Loading Google Calendar...');
    // "Your request is saved" is said once, in the line above the calendar.
    expect(card().textContent!.match(/Your request is saved/g)).toHaveLength(1);
    card().querySelector('iframe')!.dispatchEvent(new Event('load'));
    expect((card().querySelector('.dt-book-calendar-status') as HTMLElement).hidden).toBe(true);
    expect(track.mock.calls.map(c=>c[0])).not.toContain('meeting_booked');
  });
});


describe('saved inquiry continuation across every funnel', () => {
  async function capture(formId = 'debt-savings-calculator', source = 'DebtConsolidation', extra = {}) {
    return window.DTLead!.submit(formId, { formId, source, firstName: 'Ada', email: 'ada@example.com', phone: '7145550123',
      propertyUse: formId.includes('dscr') ? 'investment' : 'primary', propertyState: 'CA',
      privacyAcknowledged: true, serviceAreaVersion: POLICY.version, ...extra });
  }
  it.each(Object.entries(POLICY.inquiryForms))('%s advances straight to an inline calendar exactly once', async (formId, source) => {
    const host = document.createElement('div');
    host.innerHTML = '<div class="check">✓</div><h3>Request received</h3><button id="openLeadBookingBtn">Book a Call</button>';
    document.body.appendChild(host);
    booking.afterSubmit(host); expect(host.querySelector('iframe')).toBeNull();
    await capture(formId, source);
    booking.afterSubmit(host); booking.afterSubmit(host);
    expect(host.querySelectorAll('iframe')).toHaveLength(1);
    expect(host.querySelector<HTMLButtonElement>('#openLeadBookingBtn')!.hidden).toBe(true);
    expect(host.querySelector<HTMLElement>('.check')!.hidden).toBe(true);
    expect(host.querySelector('form')).toBeNull();
    expect(leadFetch).toHaveBeenCalledTimes(1);
  });
  // Audit item 7 (31 Oct QA review, Max chose "on its way" 1 Nov): a guide
  // request leads with its delivery heading and line; the calendar follows as
  // an optional step and focus lands on the heading, not the calendar.
  it.each([['fha-magnet', 'FHA'], ['dscr-magnet', 'DSCR'], ['rei-magnet', 'REI']])('%s shows the delivery message first and the calendar as optional', async formId => {
    const source = (POLICY.inquiryForms as Record<string, string>)[formId];
    expect(source).toBeTruthy();
    const host = document.createElement('div');
    host.innerHTML = '<div class="check">✓</div><h3>Your guide is on its way to your inbox.</h3><p>Your request is saved. Existing email preferences will be honored.</p><button id="openLeadBookingBtn">Book a Call</button>';
    document.body.appendChild(host);
    await capture(formId, source);
    booking.afterSubmit(host);
    const order = Array.from(host.children).map(el => el.tagName === 'H3' ? 'heading' : el.tagName === 'P' ? 'message' : el.classList.contains('dcp-recap-calendar') ? 'calendar' : '');
    expect(order.filter(Boolean)).toEqual(['heading', 'message', 'calendar']);
    expect(host.querySelector('h3')!.hidden).toBe(false);
    expect(document.activeElement).toBe(host.querySelector('h3'));
    expect(host.querySelector('.dt-book-sub')?.textContent).toBe('Optional: choose a time for a 15-minute call if you would like to talk it through with Darren.');
    host.remove();
  });
  it('keeps the saved success and recovery action if scheduling cannot be inserted', async () => {
    await capture();
    const host = document.createElement('div');
    host.innerHTML = '<h3>Request received</h3><button id="openLeadBookingBtn">Book a Call</button>';
    vi.spyOn(host, 'insertBefore').mockImplementation(() => { throw Error('Display unavailable'); });
    expect(() => booking.afterSubmit(host)).not.toThrow();
    expect(host.querySelector<HTMLButtonElement>('#openLeadBookingBtn')!.hidden).toBe(false);
    expect(leadFetch).toHaveBeenCalledTimes(1);
  });
  it.each(Object.entries(POLICY.inquiryForms))('%s continues without creating a second inquiry', async (formId, source) => {
    await capture(formId, source);
    booking.open();
    expect(card().querySelector('iframe')).not.toBeNull();
    expect(card().querySelector('form')).toBeNull();
    expect(card().querySelector('button[aria-label="Close booking"]')).not.toBeNull();
    expect(card().querySelector('.dt-book-calendar-heading button[aria-label="Close booking"]')).not.toBeNull();
    booking.close(); booking.open();
    expect(card().querySelector('iframe')).not.toBeNull();
    expect(leadFetch).toHaveBeenCalledTimes(1);
    expect(track.mock.calls.filter(c => c[0] === 'generate_lead')).toHaveLength(0);
  });
  it('continues on /book/ after a page reload without resubmitting', async () => {
    await capture();
    delete window.DTLead; new Function(REQUEST_SOURCE)();
    Object.defineProperty(window, 'location', {configurable:true,value:{...window.location,pathname:'/book/'}});
    const root = document.createElement('main'); root.id='dt-book-mount'; document.body.appendChild(root); booking.mount(root);
    expect(root.querySelector('iframe')).not.toBeNull(); expect(leadFetch).toHaveBeenCalledTimes(1);
    const stored = sessionStorage.getItem('dt_saved_inquiry_v1')!;
    expect(stored).not.toContain('ada@example.com'); expect(stored).not.toContain('7145550123');
  });
  it('uses the submitted property context after moving to a different funnel', async () => {
    await capture();
    Object.defineProperty(window,'location',{configurable:true,value:{...window.location,pathname:'/dscr/'}});
    booking.open(); expect(card().querySelector('iframe')).not.toBeNull(); expect(leadFetch).toHaveBeenCalledTimes(1);
  });
  it('reuses the recap iframe rather than loading a second calendar', async () => {
    const recap=document.createElement('div'); recap.className='dcp-recap-calendar'; document.body.appendChild(recap);
    expect(booking.calendar(recap,{firstName:'Ada'})).toBe(false);
    await capture(); expect(booking.calendar(recap,{firstName:'Ada'})).toBe(true);
    const frame=recap.querySelector('iframe'); booking.open();
    expect(document.querySelector('.dt-book-overlay')).toBeNull();
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    expect(recap.querySelector('iframe')).toBe(frame); expect(leadFetch).toHaveBeenCalledTimes(1);
  });
  it('outside-area capture replaces an earlier supported receipt and blocks the calendar', async () => {
    await capture();
    leadFetch=vi.fn((_url, init)=>Promise.resolve(new Response(JSON.stringify({ok:true,receipt:'saved',submissionId:JSON.parse(init.body).submissionId,disposition:'sheet-only'}))));
    await capture('debt-savings-calculator','DebtConsolidation',{propertyState:'CO'});
    booking.open();
    expect(document.querySelector('iframe')).toBeNull();
    expect(assign).toHaveBeenCalledWith('/out-of-market-primary/#recorded');
    expect(leadFetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    {privacyAcknowledged:false}, {serviceAreaVersion:'old'}, {propertyState:'CO'},
    {mortgageCurrent:'no'}, {recentBankruptcyForeclosure:'yes'}, {propertyType:'mobile-land'},
    {source:'wrong'}
  ])('does not skip screening for invalid or ineligible context %j', async extra => {
    await capture('debt-savings-calculator','DebtConsolidation',extra); booking.open();
    expect(card().querySelector('iframe')).toBeNull(); expect(card().querySelector('[data-q="bookingGoal"]')).not.toBeNull();
  });
  it('expires a saved continuation after 30 minutes', async () => {
    await capture(); const now = Date.now(); const spy=vi.spyOn(Date,'now').mockReturnValue(now + 31 * 60000);
    booking.open(); expect(card().querySelector('iframe')).toBeNull(); spy.mockRestore();
  });
  it('refreshes a newly rendered call number only with optional consent', async () => {
    const swap=vi.fn((node:Element)=>{ const a=node.querySelector('a[href^="tel:"]'); if(a){a.setAttribute('href','tel:+17145550999');a.textContent='Call (714) 555-0999';} });
    Object.assign(window,{DTConsent:{isAllowed:()=>true},CallTrk:{swap}});
    await capture(); booking.open();
    expect(card().querySelector('a[href="tel:+17145550999"]')?.textContent).toContain('(714) 555-0999');
    expect(swap).toHaveBeenCalled();
    delete (window as unknown as {CallTrk?:unknown}).CallTrk;
    delete (window as unknown as {DTConsent?:unknown}).DTConsent;
  });
});
