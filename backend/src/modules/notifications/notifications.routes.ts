import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { getUserNotificationPrefs } from '../../integrations/notifications/channelDispatchers.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  listOwnerDeliveryLogs,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  registerDevicePushToken,
  runAutomatedReminderSweep,
  updateUserNotificationPreferences
} from './notifications.service.js';
import {
  listNotificationsQuerySchema,
  notificationIdParamsSchema,
  registerDeviceTokenSchema,
  runRemindersSchema,
  updateNotificationPreferencesSchema
} from './notifications.validators.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth, requireCsrfIfCookieAuth);

notificationsRouter.get(
  '/',
  validateRequest({ query: listNotificationsQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await listUserNotifications(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

notificationsRouter.patch(
  '/:notificationId/read',
  validateRequest({ params: notificationIdParamsSchema }),
  asyncHandler(async (req, res) => {
    await markNotificationRead(req.auth!.userId, req.params.notificationId!);
    res.status(200).json({ success: true, data: { read: true } });
  })
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const updatedCount = await markAllNotificationsRead(req.auth!.userId);
    res.status(200).json({ success: true, data: { updatedCount } });
  })
);

notificationsRouter.get(
  '/preferences',
  asyncHandler(async (req, res) => {
    const preferences = await getUserNotificationPrefs(req.auth!.userId);
    res.status(200).json({ success: true, data: { preferences } });
  })
);

notificationsRouter.put(
  '/preferences',
  validateRequest({ body: updateNotificationPreferencesSchema }),
  asyncHandler(async (req, res) => {
    const preferences = await updateUserNotificationPreferences(req.auth!.userId, req.body);
    res.status(200).json({ success: true, data: { preferences } });
  })
);

notificationsRouter.post(
  '/device-tokens',
  validateRequest({ body: registerDeviceTokenSchema }),
  asyncHandler(async (req, res) => {
    const result = await registerDevicePushToken(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: result });
  })
);

notificationsRouter.get(
  '/delivery-logs',
  requireRole('OWNER', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const logs = await listOwnerDeliveryLogs(req.auth!.userId);
    res.status(200).json({ success: true, data: { logs } });
  })
);

notificationsRouter.post(
  '/reminders/run',
  requireRole('OWNER', 'SUPER_ADMIN'),
  validateRequest({ body: runRemindersSchema }),
  asyncHandler(async (req, res) => {
    const summary = await runAutomatedReminderSweep({
      ownerId: req.auth!.role === 'OWNER' ? req.auth!.userId : undefined,
      referenceDate: req.body.referenceDate
    });
    res.status(200).json({ success: true, data: summary });
  })
);
