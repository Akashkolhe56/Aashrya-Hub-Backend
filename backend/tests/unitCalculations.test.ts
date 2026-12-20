import { describe, expect, it } from 'vitest';
import { calculateBillTotals, calculateElectricityCharge } from '../src/modules/bills/billingMath.js';
import { addDaysIso, addMonthsClamped, extractBillingDay, getIstDateString, isValidIsoDate } from '../src/utils/date.js';
import { assertNonNegativePaise, formatInrFromPaise, paiseToRupees, rupeesToPaise } from '../src/utils/money.js';

describe('Unit Calculations & Core Financial/Date Invariants (Milestone 17)', () => {
  it('converts rupees and integer paise safely without IEEE-754 drift', () => {
    expect(rupeesToPaise(8000)).toBe(800000);
    expect(rupeesToPaise(199.99)).toBe(19999);
    expect(paiseToRupees(19999)).toBe(199.99);
    expect(assertNonNegativePaise(0)).toBe(0);
    expect(() => assertNonNegativePaise(-1)).toThrow(RangeError);
    expect(() => assertNonNegativePaise(12.5)).toThrow(RangeError);
    expect(formatInrFromPaise(1200000)).toContain('12,000');
  });

  it('computes electricity charges accurately and rejects reverse meter readings', () => {
    const res = calculateElectricityCharge(1250, 1350, 800);
    expect(res.unitsConsumed).toBe(100);
    expect(res.chargePaise).toBe(80000);

    const fractional = calculateElectricityCharge(10.25, 15.75, 800);
    expect(fractional.unitsConsumed).toBe(5.5);
    expect(fractional.chargePaise).toBe(4400);

    expect(() => calculateElectricityCharge(500, 490, 800)).toThrow(/less than previous reading/i);
  });

  it('computes itemized bill totals including rent, electricity, maintenance, water, previous balance, and authorized discounts', () => {
    // Part 9.2 prompt scenario: Rent 8000 + Elec 800 + Maint 500 + Water 200 + Prev 500 = 10,000 INR (1,000,000 paise)
    const bill = calculateBillTotals({
      items: [
        { itemType: 'RENT', description: 'Monthly Rent', quantity: 1, unitRatePaise: 800000 },
        { itemType: 'ELECTRICITY', description: '100 units @ ₹8', quantity: 100, unitRatePaise: 800 },
        { itemType: 'MAINTENANCE', description: 'Maintenance', quantity: 1, unitRatePaise: 50000 },
        { itemType: 'WATER', description: 'Water', quantity: 1, unitRatePaise: 20000 }
      ],
      previousOutstandingPaise: 50000
    });

    expect(bill.subtotalPaise).toBe(950000);
    expect(bill.previousOutstandingPaise).toBe(50000);
    expect(bill.totalAmountPaise).toBe(1000000);

    // Reject discount exceeding gross amount
    expect(() =>
      calculateBillTotals({
        items: [{ itemType: 'RENT', description: 'Rent', quantity: 1, unitRatePaise: 100000 }],
        discountPaise: 200000
      })
    ).toThrow(/cannot exceed gross/i);
  });

  it('calculates joining-date billing cycles and handles end-of-month clamping cleanly', () => {
    expect(isValidIsoDate('2026-04-15')).toBe(true);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(extractBillingDay('2026-04-15')).toBe(15);

    expect(addMonthsClamped('2026-04-15', 1)).toBe('2026-05-15');
    expect(addMonthsClamped('2026-01-31', 1, 31)).toBe('2026-02-28');
    expect(addMonthsClamped('2024-01-31', 1, 31)).toBe('2024-02-29');
    expect(addMonthsClamped('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addDaysIso('2026-04-15', -5)).toBe('2026-04-10');
  });

  it('resolves Asia/Kolkata (IST) calendar dates accurately across UTC midnight boundaries', () => {
    // 19:00 UTC on 2026-04-15 is 00:30 IST on 2026-04-16
    expect(getIstDateString(new Date('2026-04-15T19:00:00.000Z'))).toBe('2026-04-16');
    // 17:00 UTC on 2026-04-15 is 22:30 IST on 2026-04-15
    expect(getIstDateString(new Date('2026-04-15T17:00:00.000Z'))).toBe('2026-04-15');
  });
});
