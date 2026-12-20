/**
 * Date & billing-cycle helpers supporting joining-date rent cycles
 * and safe end-of-month clamping (e.g., Jan 31 -> Feb 28/29).
 */

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function daysInUtcMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function addMonthsClamped(isoDate: string, monthsToAdd: number, anchorDay?: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) {
    throw new RangeError(`Invalid ISO date: ${isoDate}`);
  }
  const targetDay = anchorDay ?? d;
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInUtcMonth(targetYear, targetMonth0);
  const clampedDay = Math.min(targetDay, maxDay);

  const mm = String(targetMonth0 + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) {
    throw new RangeError(`Invalid ISO date: ${isoDate}`);
  }
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function extractBillingDay(joiningDate: string): number {
  const day = Number(joiningDate.split('-')[2]);
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RangeError(`Invalid joining date: ${joiningDate}`);
  }
  return day;
}

/**
 * Returns the calendar date (YYYY-MM-DD) in Asia/Kolkata (IST) so automated
 * billing sweeps, overdue transitions, and rent reminders follow Indian local day boundaries.
 */
export function getIstDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    return new Date(date.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
  }
  return `${year}-${month}-${day}`;
}
