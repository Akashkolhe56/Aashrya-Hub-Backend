import { sweepDueRecurringBills, sweepOverdueBills } from '../modules/bills/bills.service.js';
import { runAutomatedReminderSweep } from '../modules/notifications/notifications.service.js';
import { sweepSubscriptionExpiries } from '../modules/subscriptions/subscriptions.service.js';
import { logger } from '../utils/logger.js';

let intervalHandle: NodeJS.Timeout | null = null;

export async function runScheduledMaintenanceCycle(): Promise<void> {
  try {
    const recurringResult = await sweepDueRecurringBills();
    const overdueCount = await sweepOverdueBills();
    const subResult = await sweepSubscriptionExpiries();
    const reminderResult = await runAutomatedReminderSweep();
    logger.info(
      { recurringResult, overdueCount, subResult, reminderResult },
      'Scheduled background cycle completed'
    );
  } catch (err) {
    logger.error({ err }, 'Scheduled background cycle failed');
  }
}

export function startBackgroundJobs(intervalMs = 60 * 60 * 1000): void {
  if (intervalHandle) return;
  intervalHandle = setInterval(() => {
    void runScheduledMaintenanceCycle();
  }, intervalMs);
  intervalHandle.unref();
}

export function stopBackgroundJobs(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
