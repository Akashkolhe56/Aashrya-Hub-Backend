import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const notificationIdParamsSchema = z.object({
  notificationId: z.string().trim().min(3)
});

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true')
});

export const updateNotificationPreferencesSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  whatsappEnabled: z.boolean().optional(),
  whatsappConsentGranted: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  reminderDaysBefore: z.array(z.number().int().min(-30).max(30)).min(1).max(10).optional()
});

export const registerDeviceTokenSchema = z.object({
  platform: z.enum(['ANDROID', 'IOS', 'WEB']),
  fcmToken: z.string().trim().min(10).max(512)
});

export const runRemindersSchema = z.object({
  referenceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
    .optional()
});
