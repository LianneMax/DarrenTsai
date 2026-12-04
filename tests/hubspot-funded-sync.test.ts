/**
 * Funded deal -> past client (3 Dec 2026, Max and Darren): Marcus Nichols'
 * deal was Funded but his Lead Status still said "In progress", so he stayed in
 * Darren's work queue. The rule: a funded deal makes the contact a Customer
 * (forward only) and clears Lead Status, unless another deal is still open.
 */
import { describe, expect, it } from 'vitest';
import { loadGas } from './helpers/gas-harness';

type Result = { skip?: string; changes?: Record<string, string>; openDeal?: boolean; repeatActive?: boolean };
const { gas } = loadGas<{
  fundedSyncChanges: (p: Record<string, unknown>, other: string[], repeatActive?: boolean) => Result;
  fundedRepeatActive: (closedAt: number, lastContacted: number, openTaskTimes: number[]) => boolean;
}>({ exports: ['fundedSyncChanges', 'fundedRepeatActive'] });
const DAY = 24 * 60 * 60 * 1000;

const FUNDED = '4408401652';
const LOST = '4407103176';
const UNDERWRITING = 'closedwon'; // labelled "Submitted to underwriting" in this account

describe('funded deal sync', () => {
  it('moves an in-progress client to Customer and clears Lead Status (Marcus)', () => {
    expect(gas.fundedSyncChanges({ firstname: 'Marcus', lifecyclestage: 'opportunity', hs_lead_status: 'IN_PROGRESS' }, [])).toEqual({
      changes: { lifecyclestage: 'customer', hs_lead_status: '' }, openDeal: false, repeatActive: false,
    });
  });

  // 4 Dec 2026 (Max): a past HELOC client asked about a purchase or refinance
  // months after funding, had an open task and no new deal yet; the sync cleared
  // his Connected status. Darren working them again now keeps it.
  it('keeps Lead Status for a repeat client Darren is working again', () => {
    expect(gas.fundedSyncChanges({ lifecyclestage: 'customer', hs_lead_status: 'CONNECTED' }, [FUNDED], true).skip).toBe('skipped-repeat-active');
    const r = gas.fundedSyncChanges({ lifecyclestage: 'lead', hs_lead_status: 'CONNECTED' }, [], true);
    expect(r.changes).toEqual({ lifecyclestage: 'customer' });
    expect(r.repeatActive).toBe(true);
  });

  it('counts only activity more than 30 days after the funded close', () => {
    const closed = Date.parse('2026-04-15T00:00:00Z');
    expect(gas.fundedRepeatActive(closed, closed + 200 * DAY, [])).toBe(true); // called in October
    expect(gas.fundedRepeatActive(closed, NaN, [closed + 220 * DAY])).toBe(true); // open task in November
    expect(gas.fundedRepeatActive(closed, closed - 5 * DAY, [closed - 20 * DAY])).toBe(false); // the loan itself
    expect(gas.fundedRepeatActive(closed, closed + 10 * DAY, [])).toBe(false); // closing follow-up
    expect(gas.fundedRepeatActive(NaN, NaN, [Date.now()])).toBe(true); // no close date: an open task keeps it
    expect(gas.fundedRepeatActive(NaN, Date.now(), [])).toBe(false);
  });

  it('only clears Lead Status when the contact is already a Customer', () => {
    expect(gas.fundedSyncChanges({ lifecyclestage: 'customer', hs_lead_status: 'IN_PROGRESS' }, [FUNDED, LOST]).changes).toEqual({ hs_lead_status: '' });
  });

  it('keeps Lead Status while another deal is still open (a repeat client mid-loan)', () => {
    const r = gas.fundedSyncChanges({ lifecyclestage: 'lead', hs_lead_status: 'IN_PROGRESS' }, [UNDERWRITING]);
    expect(r.changes).toEqual({ lifecyclestage: 'customer' });
    expect(r.openDeal).toBe(true);
    expect(gas.fundedSyncChanges({ lifecyclestage: 'customer', hs_lead_status: 'IN_PROGRESS' }, [UNDERWRITING]).skip).toBe('skipped-open-deal');
  });

  it('never moves a lifecycle backwards and skips aligned or TEST contacts', () => {
    expect(gas.fundedSyncChanges({ lifecyclestage: 'evangelist', hs_lead_status: '' }, []).skip).toBe('already-aligned');
    expect(gas.fundedSyncChanges({ lifecyclestage: 'customer' }, []).skip).toBe('already-aligned');
    expect(gas.fundedSyncChanges({ firstname: 'TEST', lifecyclestage: 'lead', hs_lead_status: 'NEW' }, []).skip).toBe('skipped-test');
  });
});
