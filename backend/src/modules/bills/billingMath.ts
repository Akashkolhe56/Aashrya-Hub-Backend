import { BadRequestError } from '../../utils/appError.js';
import { assertNonNegativePaise } from '../../utils/money.js';

export interface CalculatedBillLine {
  itemType: string;
  description: string;
  quantity: number;
  unitRatePaise: number;
  amountPaise: number;
}

export function calculateElectricityCharge(
  previousReading: number,
  currentReading: number,
  ratePerUnitPaise: number
): { unitsConsumed: number; chargePaise: number } {
  if (currentReading < previousReading) {
    throw new BadRequestError(
      `Current reading (${currentReading}) cannot be less than previous reading (${previousReading})`,
      undefined,
      'INVALID_METER_READING'
    );
  }
  assertNonNegativePaise(ratePerUnitPaise, 'ratePerUnitPaise');

  // Round to 3 decimal places to avoid IEEE-754 noise on meter decimals
  const unitsConsumed = Math.round((currentReading - previousReading) * 1000) / 1000;
  const chargePaise = Math.round(unitsConsumed * ratePerUnitPaise);
  return { unitsConsumed, chargePaise };
}

export function calculateBillTotals(params: {
  items: Array<{ itemType: string; description: string; quantity: number; unitRatePaise: number }>;
  previousOutstandingPaise?: number;
  taxPaise?: number;
  discountPaise?: number;
}) {
  const lines: CalculatedBillLine[] = [];
  let subtotalPaise = 0;

  for (const item of params.items) {
    assertNonNegativePaise(item.unitRatePaise, 'unitRatePaise');
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new BadRequestError('Bill item quantity must be greater than 0', undefined, 'INVALID_QUANTITY');
    }
    const amountPaise = Math.round(item.quantity * item.unitRatePaise);
    lines.push({
      itemType: item.itemType,
      description: item.description,
      quantity: item.quantity,
      unitRatePaise: item.unitRatePaise,
      amountPaise
    });
    if (item.itemType !== 'PREVIOUS_OUTSTANDING' && item.itemType !== 'DISCOUNT' && item.itemType !== 'TAX') {
      subtotalPaise += amountPaise;
    }
  }

  const previousOutstandingPaise = assertNonNegativePaise(
    params.previousOutstandingPaise ?? 0,
    'previousOutstandingPaise'
  );
  const taxPaise = assertNonNegativePaise(params.taxPaise ?? 0, 'taxPaise');
  const discountPaise = assertNonNegativePaise(params.discountPaise ?? 0, 'discountPaise');

  if (previousOutstandingPaise > 0) {
    lines.push({
      itemType: 'PREVIOUS_OUTSTANDING',
      description: 'Previous Outstanding Balance',
      quantity: 1,
      unitRatePaise: previousOutstandingPaise,
      amountPaise: previousOutstandingPaise
    });
  }
  if (taxPaise > 0) {
    lines.push({
      itemType: 'TAX',
      description: 'Applicable Taxes',
      quantity: 1,
      unitRatePaise: taxPaise,
      amountPaise: taxPaise
    });
  }
  if (discountPaise > 0) {
    lines.push({
      itemType: 'DISCOUNT',
      description: 'Authorized Discount / Credit',
      quantity: 1,
      unitRatePaise: discountPaise,
      amountPaise: discountPaise
    });
  }

  const gross = subtotalPaise + previousOutstandingPaise + taxPaise;
  if (discountPaise > gross) {
    throw new BadRequestError('Discount cannot exceed gross bill amount', undefined, 'DISCOUNT_EXCEEDS_TOTAL');
  }

  const totalAmountPaise = gross - discountPaise;

  return {
    lines,
    subtotalPaise,
    previousOutstandingPaise,
    taxPaise,
    discountPaise,
    totalAmountPaise
  };
}
