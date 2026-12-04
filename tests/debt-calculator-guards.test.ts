/**
 * Guards on the debt consolidation calculator (the homepage's until revamp phase 4,
 * /debt-consolidation/ since), scanned from the real source.
 *
 * WHY THIS FILE IS A TEXT SCAN. There is no React test renderer in this repo and
 * adding one for four assertions would be a heavier change than the fixes are.
 * The properties below are all visible in the source, and each one is a defect
 * the 26 Sep audit found live, so a scan that fails the day someone undoes them
 * is worth more than nothing:
 *
 *  - Items #1 and #13: a calculator that loads with someone else's numbers
 *    already in it submits those numbers. Both test leads that day did exactly
 *    that, and $26,500 of debt that nobody owed reached the Sheet and Darren.
 *  - Item #2: with the examples gone, an untouched tool computes from nothing,
 *    so the steps have to be gated or it shows "$0/mo" beside "Save $670/mo".
 *  - Item #3: three different savings claims on one page. They now come from one
 *    constant, so they cannot drift apart again.
 *  - Item #11: `sending` is state, read from the render already on screen, so two
 *    clicks in one tick both passed it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

const CALC = read('src/components/DebtSavingsCalculator.tsx');
// What the visitor sees. Since 10 Oct the only layout: the homepage's own copy
// of the calculator went when the homepage became the goal hub.
const VIEWS = read('src/components/DebtPageViews.tsx');
// The homepage hero since revamp phase 4; it quotes no savings figure at all.
const HERO = read('src/components/HomeHub.tsx');
const CONFIG = read('src/config.ts');
const DSCR = read('public/dscr/index.html');
const FHA = read('public/fha/index.html');

describe('the calculator does not arrive pre-filled', () => {
  it('starts both debt rows empty', () => {
    const defaults = CALC.slice(
      CALC.indexOf('const [debts, setDebts]'),
      CALC.indexOf('// Home')
    );
    expect(defaults).not.toMatch(/bal:\s*[1-9]/);
    expect(defaults).not.toMatch(/pmt:\s*[1-9]/);
    expect(defaults).not.toMatch(/rate:\s*[1-9]/);
  });

  it('marks every example number as an example', () => {
    // A bare "650000" in grey reads as a value the tool already has. "e.g."
    // is the whole difference between a hint and a claim.
    const placeholders = [...(CALC + VIEWS).matchAll(/placeholder="([^"]+)"/g)].map((m) => m[1]);
    const numeric = placeholders.filter((p) => /^[\d.]+$/.test(p));
    expect(numeric).toHaveLength(0);
  });
});

describe('the steps are gated', () => {
  it('refuses to move forward past what has been filled in', () => {
    expect(CALC).toContain('const furthestStep =');
    expect(CALC).toMatch(/if \(n > step && n > furthestStep\)/);
  });

  it('needs a debt with both a balance and a payment', () => {
    expect(CALC).toMatch(/hasDebt\s*=\s*debts\.some\(d => \(d\.bal \|\| 0\) > 0 && \(d\.pmt \|\| 0\) > 0\)/);
  });

  it('needs the home value, balance and payment before the comparison', () => {
    // A balance of 0 (a paid-off home) counts as given and needs no payment
    // (10 Oct); any other balance still needs its payment.
    expect(CALC).toContain('const hasHome = hv > 0 && balanceGiven && (mb === 0 || mp > 0);');
  });

  it('gates the pill tabs too, not only the Continue buttons', () => {
    // The tabs jump straight to any step and were the easier way past this.
    expect(VIEWS).toContain('onStep={v.goStep}');
    expect(readFileSync(resolve(__dirname, '../src/components/JourneyTimeline.tsx'), 'utf8')).toContain('onClick={()=>onStep(i+1)}');
  });
});

describe('no savings figure the visitor did not produce', () => {
  // The homepage once carried three claims at once ($1,500-$3,000 in the hero,
  // $900-$1,500 in the sticky bar and step 4, $334 from the tool's default).
  // They were folded into one constant; since 10 Oct nothing shows a range at
  // all, because the only pages that did (the homepage calculator and its
  // sticky bar) are gone. The figure never had Saxton's sign-off. A savings
  // number now only ever comes from the visitor's own inputs.
  it('quotes no dollar range anywhere a visitor can see', () => {
    for (const [name, src] of [['DebtSavingsCalculator', CALC], ['DebtPageViews', VIEWS], ['HomeHub', HERO]]) {
      expect(src, name).not.toMatch(/\$\s?\d[\d,]*\s*[–-]\s*\$\s?\d[\d,]*/);
    }
    expect(CONFIG).not.toContain('SAVINGS_RANGE');
  });
});

describe('a double click is one lead', () => {
  it('guards with a ref, written synchronously', () => {
    expect(CALC).toContain('const inFlight = useRef(false)');
    expect(CALC).toContain('if (inFlight.current || sending) return;');
    expect(CALC).toMatch(/inFlight\.current = true;\s*\n\s*setSending\(true\);/);
  });

  it('releases the guard on every failure path', () => {
    // Success replaces the form with the success card, so there is no button
    // left to re-enable and nothing to release.
    expect(CALC).toMatch(/if \(!result\.ok\) \{\s*\n\s*inFlight\.current = false;/);
  });
});

describe('the DSCR calculator does not arrive pre-filled either', () => {
  // Item #13. Three of the five DSCR Sheet rows are the untouched sample.
  it('leaves rent, price, tax and insurance empty', () => {
    for (const id of ['rent', 'price', 'tax', 'insurance']) {
      const tag = DSCR.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`));
      expect(tag, `input#${id} not found`).not.toBeNull();
      expect(tag![0]).not.toMatch(/\bvalue="[\d.]/);
    }
  });

  it('holds the result back until every input the ratio needs is given', () => {
    // R4-1. Tax and insurance are two of the four parts of PITIA, and a blank
    // counted as $0 does not make the ratio approximate, it makes it wrong in
    // the flattering direction: rent 2,000 against price 300,000 alone reads
    // 1.26 "Qualifies", the same property with ordinary tax and insurance
    // reads 0.98 "Below standard", and the 1.26 reached the Sheet, Bonzo and
    // the PDF. HOA stays optional: the field says "if any" and $0 is a real
    // answer.
    expect(DSCR).toContain('const dscrHasInputs = rent > 0 && price > 0 && tax > 0 && insurance > 0;');
    expect(DSCR).toContain('Add the annual property tax and insurance to see your DSCR');
  });

  it('sends nothing from the calculator when the calculator was not used', () => {
    // R3-3. The opt-in sits below the calculator and can be submitted without
    // it. Blank is honest and stays blank the whole way down: addMortgageFields
    // skips empty values, so the CRM gets no loan amount or rate.
    for (const field of ['dscr:', 'downPayment:', 'rate:', 'loanAmount:', 'monthlyRent:', 'annualTax:']) {
      const line = DSCR.split(/\r?\n/).find((l) => l.trim().startsWith(field));
      expect(line, `payload field ${field} not found`).toBeDefined();
      expect(line, `${field} is sent unconditionally`).toContain('dscrReady ?');
    }
  });

  it('does not hand the Contact modal a rate nobody chose', () => {
    // R3-1. #outRate shows the starting tier's rate from page load, so the
    // modal opened with Interest Rate reading 7.63% and saved it as the
    // visitor's own answer.
    const prefill = DSCR.slice(
      DSCR.indexOf('window.LF_CONTACT_PREFILL'),
      DSCR.indexOf('window.LF_CONTACT_PREFILL') + 1200,
    );
    expect(prefill).toContain('if (!(rent > 0 && price > 0)) return {};');
  });

  it('sends a blank term, not 30', () => {
    // R3-9. No Contact form on this site asks for a term.
    expect(DSCR).not.toContain('termYears: 30,');
    expect(DSCR).not.toContain('id="contactOverlay"');
  });
});

/**
 * The FHA page's own calculator.
 *
 * The page has been titled "FHA Mortgage Calculator" since it shipped and the
 * calculator was an .xlsx emailed after an opt-in. Most of this page's traffic
 * comes from YouTube on a phone, where a spreadsheet cannot be opened at all,
 * so the promise in the title was kept for almost nobody, and the success copy
 * promised a "payment breakdown" built from numbers the visitor had never been
 * asked for.
 *
 * Scanned rather than executed: it is inline ES5 in a hand-written page with no
 * build step. What matters most is that its constants and the explainer copy
 * above it cannot drift apart, because the page would then contradict itself in
 * two places a borrower can see at once.
 */
describe('the FHA estimator agrees with the page around it', () => {
  it('exists on the page the title names', () => {
    expect(FHA).toContain('id="fha-calculator"');
    expect(FHA).toContain('FHA PAYMENT ESTIMATOR');
  });

  it('uses the upfront MIP disclosed in the assumptions', () => {
    expect(FHA).toContain('var UFMIP_RATE = 0.0175;');
    const page = new DOMParser().parseFromString(FHA, 'text/html');
    const cell = [...page.querySelectorAll('.assumptions-cell')].find(el => el.querySelector('.k')?.textContent === 'Upfront MIP');
    expect(cell?.querySelector('.v')?.textContent).toBe('1.75%, financed');
  });

  it('uses the two annual MIP tiers the explainer quotes', () => {
    expect(FHA).toContain('var MIP_HIGH_LTV = 0.0055;');
    expect(FHA).toContain('var MIP_LOW_LTV = 0.0050;');
    const page = new DOMParser().parseFromString(FHA, 'text/html');
    const cell = [...page.querySelectorAll('.assumptions-cell')].find(el => el.querySelector('.k')?.textContent === 'Annual MIP');
    expect(cell?.querySelector('.v')?.textContent).toBe('0.50% to 0.55%, or 0.70% to 0.75% on loans over $726,200');
  });

  it('uses the high-balance MIP tiers on base loans over $726,200', () => {
    // An Orange County FHA loan can run well past $726,200; at the standard
    // tiers its monthly MIP read about $150 low on a $900k purchase.
    expect(FHA).toContain('var HIGH_BALANCE_BASE = 726200;');
    expect(FHA).toContain('var MIP_HB_HIGH_LTV = 0.0075;');
    expect(FHA).toContain('var MIP_HB_LOW_LTV = 0.0070;');
    expect(FHA).toContain('var highBalance = baseLoan > HIGH_BALANCE_BASE;');
  });

  it('charges MIP on the financed balance disclosed beside the assumptions', () => {
    // The long worked example was removed when the page was condensed. Keep
    // checking that the actual calculation and the visible disclosure agree.
    expect(FHA).toContain('var mip = totalLoan * mipRate / 12;');
    expect(FHA).toContain('Annual MIP uses the starting financed balance.');
  });

  it('knows the minimum down payment it advertises', () => {
    expect(FHA).toContain('var MIN_DOWN_PCT = 3.5;');
    expect(FHA).toContain('3.5%');
  });

  it('starts empty and holds the result back', () => {
    for (const id of ['fhaPrice', 'fhaDown', 'fhaRate', 'fhaTax', 'fhaIns', 'fhaHoa']) {
      const tag = FHA.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`));
      expect(tag, `input#${id} not found`).not.toBeNull();
      expect(tag![0]).not.toMatch(/\bvalue="[\d.]/);
      expect(tag![0]).toMatch(/placeholder="e\.g\./);
    }
    expect(FHA).toContain("resultCard.classList.toggle('is-waiting', !ready)");
  });

  it('no longer promises a breakdown of numbers it never asked for', () => {
    expect(FHA).not.toContain('Check your email for your FHA payment breakdown');
  });
});

/**
 * R3-7, R3-8, R4-4, R4-7: the Monthly Reset's preset answers.
 *
 * The empty-debt and empty-home gates already held, but once those were in the
 * rest of the form was answered for the visitor: HELOAN Credit Tier 680+,
 * HELOAN Term 10 Years, Best Time to Call Morning, How Did You Find Me
 * YouTube. All four reached the Sheet as fact, and the savings figure was
 * priced at the best credit band, five points better than the worst.
 */
describe('the Monthly Reset answers nothing on the visitor behalf', () => {
  it('opens every describe-the-person dropdown unchosen', () => {
    expect(CALC).toContain("useState('');");
    for (const decl of [
      'const [heloanTier, setHeloanTier] = useState',
      'const [heloanTerm, setHeloanTerm] = useState',
    ]) {
      const line = CALC.split(/\r?\n/).find((l) => l.includes(decl));
      expect(line, `${decl} not found`).toBeDefined();
      expect(line, `${decl} opens pre-answered`).toContain("useState('')");
    }
  });

  it('starts the debt rows with no type', () => {
    // R4-7. Someone with two cards typed into a row labelled "Auto Loan".
    const defaults = CALC.slice(
      CALC.indexOf('const [debts, setDebts]'),
      CALC.indexOf('// Home'),
    );
    expect(defaults).not.toContain("'Credit Card'");
    expect(defaults).not.toContain("'Auto Loan'");
    expect(CALC).toContain("{ id: uid(), type: '', bal: 0, pmt: 0, rate: 0 }");
  });

  it('prices no HELOAN until a tier and a term are chosen', () => {
    expect(CALC).toContain('const heloanPriced = tierRate > 0 && tierYears > 0;');
    expect(CALC).toContain('const heloanPmt   = heloanPriced ? calcPmt(heloanAmt, tierRate, tierYears) : 0;');
    expect(VIEWS).toContain('Pick your credit range and a term to estimate this option.');
  });

  it('sends blank rather than zero for anything not given', () => {
    expect(CALC).toContain("mortgageRate: mr > 0 ? mr : '', mortgageTerm: mt > 0 ? mt : ''");
    expect(CALC).toContain("heloanMonthlyPayment: heloanPmt > 0 ? Math.round(heloanPmt) : ''");
    expect(CALC).toContain("refiSameTermPayment: refiSameTermPmt > 0 ? Math.round(refiSameTermPmt) : ''");
    expect(CALC).toContain("weightedAvgRate: wtRate > 0 ? Math.round(wtRate * 100) / 100 : ''");
    expect(CALC).toContain("rateSourceDate: ratesLive ? rateDate : ''");
  });

  it('sends savings signed, so a payment that goes up is not a blank (R1)', () => {
    // Each was sent only when positive, which made "this costs more" look the
    // same in the Sheet as "this was never priced". An unpriced HELOAN is still
    // blank; a priced one is a number either way.
    expect(CALC).toContain('monthlySavings: Math.round(bestSigned),');
    expect(CALC).toContain('const bestSigned = heloanPmt > 0 ? Math.max(refiSave, heloanSave) : refiSave;');
    expect(CALC).toContain('refiMonthlySavings: Math.round(refiSave),');
    expect(CALC).toContain("heloanMonthlySavings: heloanPmt > 0 ? Math.round(heloanSave) : ''");
    expect(CALC).toContain("refiSameTermSavings: refiSameTermPmt > 0 ? Math.round(refiSameTermSave) : ''");
    expect(CALC).not.toMatch(/Savings: \w+Save > 0 \?/);
  });

  it('sends the equity under the name the equity and ADU pages use', () => {
    // One header, one field, on every tab. R1 first sent estimatedHomeEquity
    // here, which the Debt Consolidation schema would have left blank.
    expect(CALC).toContain("estimatedEquity: hv > 0 && balanceGiven ? Math.round(hv - mb) : ''");
    expect(CALC).not.toContain('estimatedHomeEquity');
  });

  it('no longer sends when to call or how they found Darren (R1)', () => {
    // Gone, not merely blank: a field left in the payload keeps a column alive.
    for (const gone of ['bestTime', 'leadSrc', 'bestTimeToCall', 'leadSource:']) {
      expect(CALC, gone).not.toContain(gone);
    }
    // The rescue email no longer labels them either.
    const LEAD_FN = read('netlify/functions/lead.mts');
    expect(LEAD_FN).not.toContain('bestTimeToCall');
    expect(LEAD_FN).not.toContain('"leadSource"');
  });

  it('sends what the HELOAN figures were priced at', () => {
    expect(CALC).toContain('heloanCreditTier: heloanTier, heloanTermYears: heloanTerm');
  });

  it('has no booking shortcut that skips the form', () => {
    // R3-8. Step 4's booking card opened Calendly without submitting, so a
    // visitor who had just entered their debts, home value and mortgage could
    // book a call and never create a Sheet row. Booking lives on the success
    // card, where the lead is already saved.
    const step4 = VIEWS.slice(VIEWS.indexOf('export function StepContact('), VIEWS.indexOf('export function DebtRecap('));
    expect(step4).not.toContain('openBooking');
    // The saved recap now embeds the shared calendar instead of posting a
    // second booking inquiry. The calendar is still absent from step 4.
    expect(step4).not.toContain('<SavedLeadCalendar');
    expect(VIEWS.slice(VIEWS.indexOf('export function DebtRecap('))).toContain('<SavedLeadCalendar firstName={v.fname}');
  });

  it('does not offer a text nobody answers', () => {
    // R4-4. CallRail swaps this number for a pool number, and texts to a pool
    // number land in CallRail's messaging inbox, not on Darren's phone.
    expect(CALC + VIEWS).not.toContain('Call or text');
  });
});

/**
 * R5-3 to R5-8: what the pages say when they are still waiting.
 *
 * Round 5 stopped the pages sending values nobody chose. These are the places
 * that still *described* those values: a savings line that reports "no savings
 * at this rate" before a rate exists, a breakdown listing $0 of insurance that
 * was never entered, a success message naming an email that was not sent, a
 * heading asking to review numbers the form does not collect.
 */
describe('a waiting page does not describe what it is waiting for', () => {
  const FHA = read('public/fha/index.html');
  const REI = read('public/realestateinvesting/index.html');

  it('R5-3: shows no HELOAN saving verdict before a tier and term are chosen', () => {
    expect(VIEWS).toContain("value={v.heloanPriced && v.heloanPmt > 0 ? savingsRowText(v.heloanSave) : '—'}");
  });

  it('R5-4: does not promise figures it is withholding', () => {
    expect(FHA).not.toContain('The figures below use what you entered');
    expect(FHA).toContain("'FHA needs at least ' + MIN_DOWN_PCT + '% down.'");
  });

  it('R5-4: shows a dash, not $0, for a blank escrow field', () => {
    expect(FHA).toContain('function blankOrMoney(el, value)');
    expect(FHA).toContain("put('fhaTaxOut', blankOrMoney(taxEl, tax))");
    expect(FHA).toContain("put('fhaInsOut', blankOrMoney(insEl, ins))");
    expect(FHA).toContain("put('fhaHoaOut', blankOrMoney(hoaEl, hoa))");
  });

  // 1 Nov 2026, Max's decision (audit item 7): the guide confirmations lead
  // with "on its way to your inbox", knowing that a visitor who opted out
  // earlier is skipped by guide-shared.mts and Apps Script and will not get
  // it. That is the one accepted exception, so "Existing email preferences
  // will be honored" must stay beside every such heading. The heading still
  // names only the email that is actually queued: breakdown or guide.
  it('R5-5: names the email actually requested and keeps the preferences caveat', () => {
    expect(DSCR).toContain('deliveryHeading.textContent = dscrReady');
    expect(DSCR).toContain("? 'Your DSCR breakdown is on its way to your inbox.'");
    expect(DSCR).toContain(": 'Your DSCR guide is on its way to your inbox.'");
    expect(DSCR).toContain('successBody.textContent = dscrReady');
    for (const page of [DSCR, FHA, REI]) {
      expect(page).toContain('Your request is saved. Existing email preferences will be honored.');
      expect(page).not.toContain('Check your email for the');
    }
    expect(FHA).toContain('<h3>Your FHA spreadsheet is on its way to your inbox.</h3>');
    expect(REI).toContain('<h3>Your case study is on its way to your inbox.</h3>');
  });

  it('R5-5: the guide forms carry no repeated licence line, and the footer keeps it', () => {
    // Max, 1 Nov 2026: the "Submitting requests…" line and the second
    // Privacy Policy · Terms links repeated the checkbox and the page footer.
    for (const page of [FHA, DSCR, REI]) {
      expect(page).not.toContain('Submitting requests');
      expect(page).toMatch(/NMLS[^<]{0,6}2438102/);
      expect(page).toContain('Equal Housing');
    }
  });

  it('R5-6: carries the visitor and the ad into the booking lead', () => {
    // The new-tab calendar fallback went with Calendly (15 Oct 2026). The
    // prequal posts the attribution snapshot with the lead instead.
    const CHOOSER = read('public/booking-chooser.js');
    expect(CHOOSER).toContain('window.DT.attr()');
  });

  it('R5-7: asks to review numbers only where the form carries them', () => {
    for (const [page, src] of [['dscr', DSCR], ['fha', FHA], ['rei', REI]] as const) {
      expect(src, `${page} still claims numbers in its heading`).not.toContain('Want Darren to Review Your Numbers?');
      expect(src, `${page} still claims numbers in its subtitle`).not.toContain('Just your real numbers');
      expect(src).toContain('Book a Call');
    }
    // The React modal takes it as a prop, and only /mortgage-calculator/ keeps
    // the numbers wording, because there the form really does carry them.
    const APP = read('src/App.tsx');
    const CALC_APP = read('src/MortgageCalculatorApp.tsx');
    expect(APP).toContain('useBookingEntry');
    expect(CALC_APP).toContain('useBookingEntry');
  });

  it('R5-8: sends blank, not 0, for a blank loan and rate', () => {
    for (const [page, src] of [['dscr', DSCR], ['fha', FHA], ['rei', REI]] as const) {
      expect(src, `${page} still sends a 0 loan`).not.toMatch(/cLoanAmount'\)\.value\.replace\(\/\[\^0-9\.\]\/g, ''\)\) \|\| 0/);
      expect(src, `${page} still sends a 0 rate`).not.toContain("parseFloat(el('cRate').value) || 0");
      expect(src).not.toContain('id="contactOverlay"');
    }
  });
});
