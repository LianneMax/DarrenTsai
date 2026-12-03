/**
 * Booking copy while there is no calendar (16 Oct 2026). Until BOOKING_URL in
 * public/booking-chooser.js is a real HubSpot meetings link, a passing lead is
 * called back, so /book/, the shared prequal and /home-equity/ say "Send my
 * request" and "before Darren calls you". The calendar wording comes back on
 * its own from that one setting: the chooser reads it directly, and the React
 * pages get it at build (booking-ready.config.ts -> __BOOKING_CALENDAR_READY__).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { bookingCalendarReady } from '../booking-ready.config';
import { BOOKING_CALENDAR_READY } from '../src/utils/booking';
import { StepEquityContact, StepEquityPreferences, EquityPageHero, type EquityPageView } from '../src/components/HomeEquityViews';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const SOURCE = read('public/booking-chooser.js');
const POLICY = JSON.parse(read('public/service-area-policy.json'));

/** Evaluates the chooser with a given BOOKING_URL and opens it to the contact step. */
async function contactStep(url: string) {
  document.body.innerHTML = '<p>Three quick steps. They check that Darren can help with your property <span data-booking-when>before Darren calls you</span>.</p><div id="m"></div>';
  (window as unknown as { fetch: unknown }).fetch = vi.fn(async () => ({ ok: true, json: async () => POLICY }));
  new Function(read('public/service-area.js'))();
  await vi.waitFor(() => expect((window as unknown as { DTServiceArea: { ready: () => boolean } }).DTServiceArea.ready()).toBe(true));
  new Function(SOURCE.replace(/var BOOKING_URL = '[^']*'/, `var BOOKING_URL = '${url}'`))();
  const booking = (window as unknown as { DTBooking: { mount: (el: Element) => void } }).DTBooking;
  booking.mount(document.getElementById('m')!);
  const card = () => document.querySelector('#m .dt-book-card')!;
  const intro = card().querySelector('.dt-book-guide-note')!.textContent;
  const tap = (q: string, v: string) => (card().querySelector(`[data-q="${q}"] [data-value="${v}"]`) as HTMLElement).click();
  tap('bookingGoal', 'equity');
  (card().querySelector('.dt-book-next') as HTMLElement).click();
  const sel = card().querySelector('[data-book="state"]') as HTMLSelectElement;
  sel.value = 'CA'; sel.dispatchEvent(new Event('change'));
  tap('propertyUse', 'primary');
  (card().querySelector('.dt-book-next') as HTMLElement).click();
  tap('propertyType', 'single-family-condo');
  (card().querySelector('.dt-book-next') as HTMLElement).click();
  tap('mortgageCurrent', 'yes'); tap('recentBankruptcyForeclosure', 'no');
  (card().querySelector('.dt-book-next') as HTMLElement).click();
  const form = card().querySelector('form') as HTMLFormElement;
  for (const [name,value] of Object.entries({firstName:'Ada',lastName:'Lovelace',email:'ada@example.com',phone:'7145550123'})) (form.elements.namedItem(name) as HTMLInputElement).value=value;
  form.dispatchEvent(new Event('submit',{cancelable:true}));
  return { intro, hero: document.querySelector('[data-booking-when]')!.textContent, button: card().querySelector('.dt-book-next')!.textContent };
}

beforeEach(() => { document.body.innerHTML = ''; });

describe('one setting decides the booking wording', () => {
  it('reads the supplied Google schedule in the build flag and chooser alike', () => {
    expect(SOURCE).toContain('https://calendar.google.com/calendar/appointments/schedules/');
    expect(bookingCalendarReady()).toBe(true);
    expect(BOOKING_CALENDAR_READY).toBe(true);
  });

  it('says "Send my request" and "before Darren calls you" while it is the placeholder', async () => {
    const s = await contactStep('https://meetings.hubspot.com/PLACEHOLDER');
    expect(s.button).toBe('Send my request');
    expect(s.intro).toContain('before Darren calls you');
    expect(s.hero).toBe('before Darren calls you');
    expect(SOURCE).toContain('Darren has your details and will call you to set a time.');
  });

  it('brings the calendar wording back on its own once a real link is set', async () => {
    const s = await contactStep('https://calendar.google.com/calendar/appointments/schedules/AcZssZ2jtRO6oFZU1VgtFGePqnIMm8cYDO5eRRXAyu-5cuX9stZDl4mkCOn5nV83SFtW4BtfxhPu336X?gv=true');
    expect(s.button).toBe('See Darren’s calendar'.replace('’', "'"));
    expect(s.intro).toContain('before you pick a time');
    expect(s.hero).toBe('before you pick a time');
  });
});

describe('/home-equity/ follows the same setting', () => {
  const v = { sending: false, fname: '', setFname: () => {}, lname: '', setLname: () => {}, email: '', setEmail: () => {},
    emailHint: null, setEmailHint: () => {}, phone: '', setPhone: () => {}, message:'', setMessage:()=>{}, goStep: () => {}, submitLead: () => {} } as unknown as EquityPageView;

  it('offers the calendar after a saved request when the schedule is configured', () => {
    // The send button moved to its own Review step 1 Nov (Max).
    expect(renderToStaticMarkup(<StepEquityPreferences v={v} />)).toContain('See Darren&#x27;s Calendar');
    expect(renderToStaticMarkup(<StepEquityContact v={v} />)).toContain('pick a time on Darren');
    expect(renderToStaticMarkup(<EquityPageHero />)).not.toContain('Calendar');
  });
});

/**
 * SMS consent v6 (1 Nov 2026, Max approved). CallRail's 10DLC template was
 * compressed: frequency, rates, HELP, STOP and the SMS Privacy Policy | Terms
 * links are said once under both boxes, because Twilio's web form checklist is
 * per form. What must not change: two separate, optional, unchecked boxes, the
 * brand in each, "automated technology" on marketing, and every element of the
 * shared line. The recorded consent text is each box plus that line, so the
 * Sheet's evidence holds everything the visitor saw.
 */
describe('SMS consent v6 keeps every 10DLC element on every form', () => {
  const INFO = 'I agree to receive texts from Darren Tsai (Ren Marketing Group LLC) about my inquiry and appointments.';
  const MARKETING = 'I agree to receive marketing texts from Darren Tsai (Ren Marketing Group LLC), which may be sent using automated technology.';
  const TERMS = 'Optional, and not a condition of purchase or of submitting this form. Message frequency varies. Msg & data rates may apply. Reply HELP for help or STOP to opt out.';
  const DISPLAY = ['src/components/ComplianceDisclosure.tsx', 'public/dscr/index.html', 'public/fha/index.html', 'public/realestateinvesting/index.html'];
  const RECORDED = ['public/compliance.js', 'src/hooks/useLeadSubmit.ts'];

  it('names the brand, the message type and the required disclosures', () => {
    for (const label of [INFO, MARKETING]) expect(label).toContain('Darren Tsai (Ren Marketing Group LLC)');
    expect(MARKETING).toContain('marketing texts');
    expect(MARKETING).toContain('automated technology');
    for (const element of ['Message frequency varies', 'Msg & data rates may apply', 'Reply HELP for help', 'STOP to opt out', 'not a condition of purchase']) expect(TERMS).toContain(element);
  });
  it.each(DISPLAY)('%s shows both boxes, the shared line and the SMS links once each', file => {
    const src = read(file);
    for (const text of [INFO, MARKETING, TERMS.replace('&', '&amp;')]) expect(src.split(text)).toHaveLength(2);
    expect(src).toMatch(/opt out\. <a href="\/privacy-policy\/"[^>]*>SMS Privacy Policy<\/a> \| <a href="\/legal\/"[^>]*>Terms<\/a><\/p>/);
    expect(src).not.toMatch(/By checking this box|Message frequency will vary|Text messages are optional and not a condition/);
  });
  it('the booking chooser draws the same pieces and records label plus line', () => {
    const value = (name: string) => SOURCE.match(new RegExp(`var ${name} = '([^']+)'`))?.[1];
    expect([value('SMS_INFO_LABEL'), value('SMS_MARKETING_LABEL'), value('SMS_TERMS')]).toEqual([INFO, MARKETING, TERMS]);
    expect(SOURCE).toContain("var SMS_INFO_TEXT = SMS_INFO_LABEL + ' ' + SMS_TERMS;");
    expect(SOURCE).toContain("var SMS_MARKETING_TEXT = SMS_MARKETING_LABEL + ' ' + SMS_TERMS;");
    // 28 Nov 2026 layout: the terms line closes the optional-texts group, and the
    // required acknowledgement comes after it, on its own.
    expect(SOURCE).toContain("esc(SMS_TERMS) + SMS_LINKS + '</p></div>'");
    const group = SOURCE.indexOf('dt-book-sms-group');
    const wrapper = SOURCE.indexOf('<div class="dt-book-privacy-ack">');
    const ack = SOURCE.indexOf('name="privacy" required');
    expect(group).toBeGreaterThan(-1);
    expect(wrapper).toBeGreaterThan(group);
    expect(ack).toBeGreaterThan(wrapper);
    expect(SOURCE).toContain('smsInformationalConsentText: SMS_INFO_TEXT');
    expect(SOURCE).toContain('smsConsentText: SMS_MARKETING_TEXT');
  });
  it.each(RECORDED)('%s records each box with the shared line under version v6', file => {
    const src = read(file);
    expect(src).toContain(`'${INFO} ${TERMS}'`);
    expect(src).toContain(`'${MARKETING} ${TERMS}'`);
    expect(src).toContain("'2026-11-01-v6'");
    expect(src).not.toContain('2026-10-15-v5');
  });
  it('keeps the boxes optional and unchecked by default', () => {
    for (const file of DISPLAY) {
      expect(read(file)).not.toMatch(/data-sms(-info)?-form="[^"]*"[^>]*\b(checked|required)/);
    }
    expect(SOURCE).toContain(`name="smsInfo"' + (contact.smsInfo ? ' checked' : '')`);
    expect(SOURCE).toContain(`name="smsMarketing"' + (contact.smsMarketing ? ' checked' : '')`);
  });
});

describe('the other consent words are untouched', () => {
  it('keeps the privacy acknowledgement and the booking disclosure', () => {
    expect(SOURCE).toContain('I acknowledge the <a href="/privacy-policy/" target="_blank" rel="noopener">Privacy Policy</a> and <a href="/legal/" target="_blank" rel="noopener">Terms &amp; Legal Disclosures</a>. (Required)');
    // Max, 1 Nov 2026: the licence line repeated the page footer under every
    // form, so it was removed. The footer keeps NMLS, DRE and Equal Housing.
    expect(SOURCE).not.toContain('Ren Marketing Group LLC / Saxton Mortgage. Not a loan application');
  });

  it('describes recording and service screening without promising an unsupported inquiry a mortgage review', () => {
    expect(SOURCE).toContain('>Submitting records your inquiry and checks service availability. Calendar access depends on the property and your answers.');
    expect(SOURCE).not.toContain('Submitting requests a mortgage review');
  });

  it('keeps the whole block visible: nothing collapsed behind a toggle', () => {
    for (const f of ['src/components/ComplianceDisclosure.tsx', 'public/booking-chooser.js']) {
      expect(read(f), f).not.toMatch(/<details|read more|show more/i);
    }
  });
});

describe('the flag reaches every build path', () => {
  it('is defined for the app build, the pre-rendered shells and the tests', () => {
    const vite = read('vite.config.ts');
    // Twice: the build itself, and the shell renderer, whose server runs with configFile: false.
    expect(vite.match(/__BOOKING_CALENDAR_READY__: JSON\.stringify\(bookingCalendarReady\(\)\)/g)).toHaveLength(2);
    expect(read('vitest.config.ts')).toContain('__BOOKING_CALENDAR_READY__: JSON.stringify(bookingCalendarReady())');
  });
});

describe('React forms format a US number the same way (16 Oct 2026)', () => {
  it.each([
    ['714', '714'], ['7145', '(714) 5'], ['7145550123', '(714) 555-0123'],
    ['17145550123', '(714) 555-0123'], ['+1 (714) 555-0123', '(714) 555-0123'], ['+1 714 555 0123 99', '(714) 555-0123'],
  ])('turns %s into %s', async (typed, shown) => {
    const { formatUsPhone } = await import('../src/utils/phone');
    expect(formatUsPhone(typed)).toBe(shown);
  });

  it('is what every React phone field uses, still validated as a US number', () => {
    for (const f of ['src/components/DebtPageViews.tsx', 'src/components/HomeEquityViews.tsx', 'src/components/PageParts.tsx']) {
      const src = read(f);
      expect(src, f).toContain('formatUsPhone(');
      expect(src, f).not.toContain('AsYouType');
    }
    for (const f of ['src/components/HomeEquityCalculator.tsx', 'src/components/AduCalculator.tsx', 'src/components/DebtSavingsCalculator.tsx']) {
      // isValidUsPhone is isValidPhoneNumber(value, 'US') on +1 metadata (item 9, 1 Nov).
      expect(read(f), f).toMatch(/isValidUsPhone\(/);
    }
    expect(read('src/utils/phone.ts')).toMatch(/isValidPhoneNumber\(value, 'US', /);
  });
});

describe('readable consent sizes (19 Oct 2026)', () => {
  it('keeps SMS and disclosure copy readable in both consent stylesheets', () => {
    for (const f of ['public/compliance.css', 'src/index.css']) {
      const css = read(f);
      expect(css, f).toContain('.compliance-disclosure p{margin:8px 0;font-size:14px;line-height:1.45}');
      expect(css, f).toContain('.compliance-disclosure p.sms-details{font-size:14.5px;line-height:1.45}');
    }
    expect(SOURCE).toContain(".dt-book-note-sms{font-size:12.5px;");
    expect(SOURCE).toContain(".dt-book-note{margin:12px 0 0;font-size:11px;");
  });
});

/**
 * The booking card's Call link starts from the site's one real number, like
 * every other number on the site; CallRail's swap.js replaces it, link and
 * text, with the visitor's tracking number once cookies are accepted, including
 * on links added after load (checked live, 16 Oct 2026).
 */
describe('the booking card number', () => {
  it('is the same real number as the rest of the site, for CallRail to swap', () => {
    const config = /export const PHONE = "([^"]+)"/.exec(read('src/config.ts'))![1];
    expect(SOURCE).toContain(`var PHONE_DISPLAY = '${config}';`);
    expect(SOURCE).toContain(`var PHONE_HREF = 'tel:+1${config.replace(/\D/g, '')}';`);
  });
});
