/**
 * Integer-paise monetary helpers (100 paise = 1 INR).
 * All financial calculations must stay in integer paise on the backend.
 */

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) {
    throw new RangeError('Rupee amount must be a finite number');
  }
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('Paise amount must be a safe integer');
  }
  return paise / 100;
}

export function assertNonNegativePaise(paise: number, label = 'amount'): number {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new RangeError(`${label} must be a non-negative integer in paise`);
  }
  return paise;
}

export function formatInrFromPaise(paise: number): string {
  const value = paiseToRupees(paise);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  }).format(value);
}
