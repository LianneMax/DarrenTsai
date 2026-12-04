/**
 * The confirmation email's contexts (netlify/functions/send-contact-confirmation.mts).
 *
 * WHY THIS FILE EXISTS. The contact confirmation is LIVE: it has gone to every
 * contact modal lead since 29 Sep. On 8 Oct the template gained four more sets
 * of words (debt, home equity, ADU, mortgage calculator review) so they could
 * be rendered and signed off, and that was done inside the live file, because
 * the brief asks for one email system and a preview drawn from a copy of the
 * template is a picture of the copy.
 *
 * That is only safe if two things hold, and both are easy to break by accident:
 *
 *  1. The email that is being sent today has not changed by a single byte.
 *  2. Nothing sends a context yet, so the four drafts cannot reach anybody.
 *
 * The rest pins what each draft may and may not say, which is the part a
 * borrower reads: the request was received, not reviewed; no deadline; no
 * figure from a calculator; nothing posted echoed back as HTML.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildEmailHtml, copyFor, CONTEXT_NAMES } from '../netlify/functions/send-contact-confirmation.mts';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const DRAFTS = ['debt', 'home-equity', 'adu', 'mortgage-review'];

describe('the email being sent today is untouched', () => {
  it('renders byte for byte what it did before the contexts existed', () => {
    // Hashes of the handler's output captured from the commit before this
    // change, for a lead with a message that needs escaping and one without.
    // Re-captured 27 Oct 2026 after the visual release audit found that white
    // CTA text on #219ebc failed normal-text contrast. Only the button's
    // background changed to the site's #177f94; approved copy is retained.
    // Re-captured 31 Oct 2026: "No credit pull, no obligation." became
    // "No obligation. Not a loan application." (credit-pull claim not approved
    // by Saxton). No other byte changed.
    // Re-captured 21 Nov 2026: the font stack only (Outfit, then the device's
    // system font, then Arial; plus the Outlook [if mso] pin). No copy changed.
    // Re-captured 21 Nov 2026 (later): the redesign Max approved that day. The
    // shared layout (netlify/lib/email-layout.mts) and Darren's voice for all
    // five contexts. The hash still pins the contact email between deliberate
    // changes.
    // Re-captured 4 Dec 2026: the contact line only, "call or text me at
    // (714) 676-8170" (Darren's CallRail number, his 2 Dec notes). No copy changed.
    // Re-captured 5 Dec 2026 (Max): the button's link only, /book/ to Darren's
    // calendar. Swapping the old /book/ link back in reproduces the 4 Dec hashes
    // (556e3b15..., 2ce9125b...) exactly, so nothing else changed.
    expect(sha(buildEmailHtml({ firstName: 'Sam', email: 's@example.com', message: 'Want to clear two <cards> & a loan' })))
      .toBe('7ee549cf312edbd38e1706eeccfb6be5432f62e7266ecc8fd48f83e06bb9fed3');
    expect(sha(buildEmailHtml({ email: 's@example.com' })))
      .toBe('e171236b4e72cdd32038225edc8740d341066e52853269a72b5b4da2d831afa0');
  });

  it('is what a lead with no context, or one it has never heard of, gets', () => {
    const live = buildEmailHtml({ firstName: 'Sam', message: 'hello' });
    for (const context of ['', 'contact', 'nonsense', '__proto__', 'constructor']) {
      expect(buildEmailHtml({ firstName: 'Sam', message: 'hello', context }), context).toBe(live);
    }
    expect(copyFor({}).subject).toBe("Got your info, here's my calendar");
  });

  it('is still what every contact lead is sent: the Apps Script names no context for them', () => {
    // Wired up on 10 Oct (copy approved by Max). A contact lead's body is the
    // four fields it always was; only the calculator funnels add a context.
    const gas = read('google-apps-script.js');
    const sender = gas.slice(gas.indexOf('function sendContactConfirmation'), gas.indexOf('/** Run whichever guide applies'));
    expect(sender).toContain("message: data.message || ''");
    expect(sender).toContain("if (context !== 'contact') {");
  });

  it('lists the five contexts and no more', () => {
    expect(CONTEXT_NAMES).toEqual(['contact', ...DRAFTS]);
  });
});

describe.each(DRAFTS)('the %s draft', (context) => {
  const lead = {
    context, firstName: 'Alex', goal: 'Renovation / ADU', projectPurpose: 'Rental ADU',
    message: context === 'mortgage-review' ? 'Keep the payment under 2,800.' : '',
  };
  const html = buildEmailHtml(lead);
  const live = buildEmailHtml({ firstName: 'Alex' });
  /** Everything from the divider above the footer to the end. */
  const footer = (s: string) => s.slice(s.indexOf('<!-- footer -->'));
  /** Everything before the headline: the head, the styles and the teal header. */
  const top = (s: string) => s.slice(s.indexOf('<body'), s.indexOf('<div class="h1"'));

  it('shares the contact email design: same header, signature, licence footer and unsubscribe', () => {
    expect(footer(html)).toBe(footer(live));
    expect(footer(html)).toContain('Saxton Mortgage, LLC | NMLS #1717191');
    expect(footer(html)).toContain('Unsubscribe');
    // The header block differs only by the hidden inbox preview line.
    const strip = (s: string) => s.replace(/<span style="display:none[^>]*>[^<]*<\/span>/, '');
    expect(strip(top(html))).toBe(strip(top(live)));
    expect(html).toContain('All the best,<br>');
    expect(html).toContain('<span style="font-weight:600;color:#223d55;">Darren</span>');
    expect(html).toContain('Hi Alex,');
  });

  it('says Darren will reach out, with no deadline', () => {
    expect(html).toContain('Got your ');
    // Darren's own home-equity copy (1 Dec 2026) invites the call instead.
    expect(html).toMatch(/If you'd rather not wait for me to reach out|That's exactly what we'll figure out on a quick call/);
    for (const promise of [/within \d/i, /business day/i, /\bshortly\b/i, /\btoday\b/i, /\bsoon as\b/i]) {
      expect(html, String(promise)).not.toMatch(promise);
    }
  });

  it('does not claim a review, an approval or a quote', () => {
    for (const claim of [/has reviewed/i, /have reviewed/i, /I reviewed/i, /you qualify/i, /pre-?approved/i, /guarantee/i, /best (loan|option)/i]) {
      expect(html, String(claim)).not.toMatch(claim);
    }
  });

  it('repeats no figure from a calculator and promises no attachment', () => {
    const body = html.slice(html.indexOf('<div class="h1"'), html.indexOf('<!-- footer -->'));
    const said = body.replace(/<[^>]+>/g, ' ').replace(/Keep the payment under 2,800\./, '').replace(/\(714\) 676-8170/, '');
    expect(said).not.toMatch(/\$\s?\d/);
    expect(said).not.toMatch(/\d+(\.\d+)?\s?%/);
    expect(html).not.toMatch(/attach/i);
    expect(html).not.toMatch(/\bPDF\b/);
  });

  it('opens Darren\'s calendar directly, never /book/ (no second lead)', () => {
    // 3 Dec 2026 (Max): the home equity form already screened this lead, so
    // /book/'s prequal would only ask again and save a second lead. The
    // mortgage review has not been screened, so it keeps /book/. The contact
    // email joined this on 5 Dec (its leads came through the /book/ prequal).
    if (context === 'mortgage-review') return;
    expect(html).toContain('https://calendar.google.com/calendar/appointments/schedules/');
    expect(html).not.toContain('realdarrentsai.com/book/');
  });

  it('keeps /book/, with its own campaign, only for the mortgage review', () => {
    const link = /href="(https:\/\/realdarrentsai\.com\/book\/[^"]+)"/.exec(buildEmailHtml({ context: 'mortgage-review' }))![1];
    expect(link).toContain('utm_source=email&utm_medium=confirmation');
    expect(link).toContain('utm_campaign=' + copyFor({ context: 'mortgage-review' } as never).campaign);
    for (const context of ['contact', 'debt', 'adu']) expect(buildEmailHtml({ context })).not.toContain('realdarrentsai.com/book/');
  });

  it('sends the contact email straight to the calendar (5 Dec, no second /book/ lead)', () => {
    // A contact lead came through the /book/ prequal already; its button must
    // not send them through it again.
    for (const lead of [{ context: 'contact' }, {}]) {
      const html = buildEmailHtml(lead);
      expect(html).toContain('https://calendar.google.com/calendar/appointments/schedules/');
      expect(html).toContain('>Pick a time</a>');
    }
  });

  it('carries no em-dash and has a subject of its own', () => {
    expect(html).not.toContain('—');
    expect(copyFor(lead).subject).not.toBe(copyFor({}).subject);
    expect(html).toContain(`<title>${copyFor(lead).subject}</title>`);
  });
});

describe('what a visitor chose is named from a fixed list, never echoed', () => {
  it('names a home equity goal the form offers', () => {
    expect(buildEmailHtml({ context: 'home-equity', goal: 'Pay Off Debt' })).toContain("You mentioned it's for paying off debt.");
    expect(buildEmailHtml({ context: 'home-equity', goal: 'Major Expense' })).toContain('for a major expense.');
  });

  it('names an ADU purpose the form offers', () => {
    expect(buildEmailHtml({ context: 'adu', projectPurpose: 'ADU for family' })).toContain("You mentioned it's an ADU for family.");
  });

  it('says nothing for "Something Else", "Other", or no answer', () => {
    for (const goal of ['Something Else', '', undefined]) {
      expect(buildEmailHtml({ context: 'home-equity', goal })).not.toContain('You mentioned');
    }
    expect(buildEmailHtml({ context: 'adu', projectPurpose: 'Other' })).not.toContain('You mentioned');
  });

  it('drops a posted value it does not recognise instead of printing it', () => {
    const html = buildEmailHtml({ context: 'home-equity', goal: '<script>alert(1)</script>', projectPurpose: '<img src=x>' });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('alert(1)');
    expect(buildEmailHtml({ context: 'adu', projectPurpose: 'constructor' })).not.toContain('You mentioned');
  });

  it('still escapes the free text in the "What you told me" box', () => {
    const html = buildEmailHtml({ context: 'mortgage-review', message: '<b>hi</b> & bye' });
    expect(html).toContain('&lt;b&gt;hi&lt;/b&gt; &amp; bye');
    expect(html).not.toContain('<b>hi</b>');
  });
});

describe('the previews', () => {
  it('are rendered from the real template, by a script that sends nothing', () => {
    const script = read('scripts/build-email-previews.mjs');
    expect(script).toContain("netlify/functions/send-contact-confirmation.mts");
    expect(script).toContain('buildEmailHtml(p.lead)');
    expect(script).not.toContain('api.resend.com');
    expect(script).not.toMatch(/\bfetch\(/);
    expect(read('package.json')).toContain('"emails": "node scripts/build-email-previews.mjs"');
  });
});

describe('the equity requests name the Equity Strategy call', () => {
  // Audit item 6 (31 Oct QA review): the home-equity front door's one offer
  // (positioning, 15 Oct), renamed from the 15-Minute Equity Audit to Equity
  // Strategy on 3 Dec 2026. Only the equity contexts say it; the live contact
  // email and the mortgage review are not equity requests.
  it.each(['debt', 'adu'])('%s offers the call in its closing line', context => {
    expect(copyFor({ context } as never).closing).toContain('book your 15-minute Equity Strategy call');
  });
  it('home-equity uses Darren\'s copy and names the call on its button', () => {
    const html = buildEmailHtml({ context: 'home-equity', firstName: 'Alex' });
    expect(html).toContain('A realistic range of what you could actually access');
    expect(html).toContain('HELOC, cash-out refi, home equity loan, or doing nothing');
    expect(html).toContain('Book my Equity Strategy call');
    expect(html).not.toContain('Equity Audit');
  });
  it.each(['contact', 'mortgage-review'])('%s keeps the plain wording', context => {
    expect(copyFor({ context } as never).closing).not.toContain('Equity Audit');
    expect(copyFor({ context } as never).closing).not.toContain('Equity Strategy');
    expect(copyFor({ context } as never).closing).toContain('grab 15 minutes on my calendar');
  });
  it('never calls it a qualification call', () => {
    for (const context of CONTEXT_NAMES) expect(buildEmailHtml({ email: 's@example.com', context } as never)).not.toMatch(/qualification/i);
  });
});

describe('email font stack (21 Nov 2026)', () => {
  const files = ['send-contact-confirmation', 'send-dscr-guide', 'send-fha-guide', 'send-rei-guide'];
  it.each(files)('%s renders through the shared layout, not its own font', (f) => {
    const src = read(`netlify/functions/${f}.mts`);
    expect(src).toContain('renderEmail(');
    expect(src).not.toMatch(/"Arial,Helvetica,sans-serif"/);
  });
  it('the shared layout uses the shared stack and head', () => {
    const src = read('netlify/lib/email-layout.mts');
    expect(src).toContain('const FONT = EMAIL_FONT;');
    expect(src).toContain('${EMAIL_FONT_HEAD}');
  });
  it('the live email starts with Outfit and still falls back to Arial', () => {
    const html = buildEmailHtml({ firstName: 'Sam', email: 's@example.com' });
    expect(html).toContain("font-family:Outfit,system-ui,");
    expect(html).toContain("Arial,sans-serif");
    expect(html).toContain('outfit-v15-latin.woff2');
    expect(html).toContain('<!--[if mso]>');
    expect(html).not.toMatch(/style="[^"]*font-family:[^"]*"[^"]*Segoe/);
  });
});
