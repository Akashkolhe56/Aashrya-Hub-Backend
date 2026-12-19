import { Router } from 'express';
import { adminAuthRouter } from '../../modules/auth/adminAuth.routes.js';
import { authRouter } from '../../modules/auth/auth.routes.js';
import { adminOpsRouter, supportRouter } from '../../modules/admin/adminOps.routes.js';
import { aiRouter } from '../../modules/ai/ai.routes.js';
import { billsRouter } from '../../modules/bills/bills.routes.js';
import { depositsRouter } from '../../modules/deposits/deposits.routes.js';
import { documentsRouter } from '../../modules/documents/documents.routes.js';
import { expensesRouter } from '../../modules/expenses/expenses.routes.js';
import { invitationsRouter } from '../../modules/invitations/invitations.routes.js';
import { maintenanceRouter } from '../../modules/maintenance/maintenance.routes.js';
import { messagesRouter } from '../../modules/messages/messages.routes.js';
import { notificationsRouter } from '../../modules/notifications/notifications.routes.js';
import {
  adminPaymentCollectionRouter,
  paymentCollectionRouter
} from '../../modules/paymentCollection/paymentCollection.routes.js';
import { adminPaymentsRouter, paymentsRouter } from '../../modules/payments/payments.routes.js';
import { propertiesRouter } from '../../modules/properties/properties.routes.js';
import { adminReportsRouter } from '../../modules/reports/adminReports.routes.js';
import { reportsRouter } from '../../modules/reports/reports.routes.js';
import { adminSubscriptionsRouter } from '../../modules/subscriptions/adminSubscriptions.routes.js';
import { subscriptionsRouter } from '../../modules/subscriptions/subscriptions.routes.js';
import { tenanciesRouter } from '../../modules/tenancies/tenancies.routes.js';
import { syncRouter } from '../../modules/sync/sync.routes.js';
import { unitsRouter } from '../../modules/units/units.routes.js';
import { healthRouter } from './health.routes.js';

export const v1Router = Router();

v1Router.use(healthRouter);
v1Router.use('/auth', authRouter);
v1Router.use('/admin', adminAuthRouter);
v1Router.use('/admin', adminSubscriptionsRouter);
v1Router.use('/admin', adminPaymentCollectionRouter);
v1Router.use('/admin', adminPaymentsRouter);
v1Router.use('/admin', adminReportsRouter);
v1Router.use('/admin', adminOpsRouter);
v1Router.use('/properties', propertiesRouter);
v1Router.use('/units', unitsRouter);
v1Router.use('/invitations', invitationsRouter);
v1Router.use('/tenancies', tenanciesRouter);
v1Router.use('/bills', billsRouter);
v1Router.use('/subscriptions', subscriptionsRouter);
v1Router.use('/payment-collection', paymentCollectionRouter);
v1Router.use('/payments', paymentsRouter);
v1Router.use('/documents', documentsRouter);
v1Router.use('/deposits', depositsRouter);
v1Router.use('/notifications', notificationsRouter);
v1Router.use('/maintenance', maintenanceRouter);
v1Router.use('/messages', messagesRouter);
v1Router.use('/expenses', expensesRouter);
v1Router.use('/reports', reportsRouter);
v1Router.use('/ai', aiRouter);
v1Router.use('/support', supportRouter);
v1Router.use('/sync', syncRouter);
