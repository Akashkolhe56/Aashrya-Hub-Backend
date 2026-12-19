import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { publishSyncEvent } from '../sync/sync.service.js';
import {
  approveAndPublishBill,
  bulkGenerateMonthlyBills,
  cancelBill,
  correctElectricityReading,
  createBill,
  createElectricityMeter,
  generateBillPdfBuffer,
  generateReceiptPdfBuffer,
  getBillDetail,
  listElectricityMeters,
  listMeterReadings,
  listOwnerBills,
  listTenantBills,
  recordDirectOfflinePayment,
  recordElectricityReading,
  reportOfflinePayment,
  sweepOverdueBills,
  updateDraftBill,
  verifyOfflinePayment
} from './bills.service.js';
import {
  billIdParamsSchema,
  bulkGenerateBillsSchema,
  correctReadingParamsSchema,
  correctReadingSchema,
  createBillSchema,
  createMeterSchema,
  listBillsQuerySchema,
  meterIdParamsSchema,
  paymentIdParamsSchema,
  recordDirectOfflinePaymentSchema,
  recordReadingSchema,
  reportOfflinePaymentSchema,
  updateDraftBillSchema,
  verifyOfflinePaymentSchema
} from './bills.validators.js';

export const billsRouter = Router();

billsRouter.use(requireAuth, requireCsrfIfCookieAuth);

// Tenant bill listing
billsRouter.get(
  '/my',
  requireRole('TENANT'),
  asyncHandler(async (req, res) => {
    const bills = await listTenantBills(req.auth!.userId);
    res.status(200).json({ success: true, data: { bills } });
  })
);

// Electricity meters & readings (Owner)
billsRouter.get(
  '/meters',
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const unitId = typeof req.query.unitId === 'string' ? req.query.unitId : undefined;
    const meters = await listElectricityMeters(req.auth!.userId, unitId);
    res.status(200).json({ success: true, data: { meters } });
  })
);

billsRouter.post(
  '/meters',
  requireRole('OWNER'),
  validateRequest({ body: createMeterSchema }),
  asyncHandler(async (req, res) => {
    const meter = await createElectricityMeter(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { meter } });
  })
);

billsRouter.get(
  '/meters/:meterId/readings',
  requireRole('OWNER'),
  validateRequest({ params: meterIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const readings = await listMeterReadings(req.auth!.userId, req.params.meterId!);
    res.status(200).json({ success: true, data: { readings } });
  })
);

billsRouter.post(
  '/meters/:meterId/readings',
  requireRole('OWNER'),
  validateRequest({ params: meterIdParamsSchema, body: recordReadingSchema }),
  asyncHandler(async (req, res) => {
    const reading = await recordElectricityReading(req.auth!.userId, req.params.meterId!, req.body);
    res.status(201).json({ success: true, data: { reading } });
  })
);

billsRouter.post(
  '/meters/:meterId/readings/:readingId/correct',
  requireRole('OWNER'),
  validateRequest({ params: correctReadingParamsSchema, body: correctReadingSchema }),
  asyncHandler(async (req, res) => {
    const reading = await correctElectricityReading(
      req.auth!.userId,
      req.params.meterId!,
      req.params.readingId!,
      req.body
    );
    res.status(201).json({ success: true, data: { reading } });
  })
);

// Owner bill generation & overdue sweep
billsRouter.post(
  '/bulk-generate',
  requireRole('OWNER'),
  validateRequest({ body: bulkGenerateBillsSchema }),
  asyncHandler(async (req, res) => {
    const result = await bulkGenerateMonthlyBills(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: result });
  })
);

billsRouter.post(
  '/sweep-overdue',
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const updatedCount = await sweepOverdueBills(req.auth!.userId);
    res.status(200).json({ success: true, data: { updatedCount } });
  })
);

// Payment verification & receipt PDFs
billsRouter.post(
  '/payments/:paymentId/verify',
  requireRole('OWNER'),
  validateRequest({ params: paymentIdParamsSchema, body: verifyOfflinePaymentSchema }),
  asyncHandler(async (req, res) => {
    const bill = await verifyOfflinePayment(req.auth!.userId, req.params.paymentId!, req.body);
    res.status(200).json({ success: true, data: { bill } });
  })
);

billsRouter.get(
  '/payments/:paymentId/receipt/pdf',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: paymentIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { filename, buffer } = await generateReceiptPdfBuffer(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.paymentId!
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  })
);

// Owner bill CRUD & publishing
billsRouter.get(
  '/',
  requireRole('OWNER'),
  validateRequest({ query: listBillsQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listOwnerBills(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

billsRouter.post(
  '/',
  requireRole('OWNER'),
  validateRequest({ body: createBillSchema }),
  asyncHandler(async (req, res) => {
    const bill = await createBill(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { bill } });
  })
);

billsRouter.get(
  '/:billId',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: billIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const bill = await getBillDetail(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.billId!
    );
    res.status(200).json({ success: true, data: { bill } });
  })
);

billsRouter.get(
  '/:billId/pdf',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: billIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { filename, buffer } = await generateBillPdfBuffer(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.billId!
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  })
);

billsRouter.patch(
  '/:billId',
  requireRole('OWNER'),
  validateRequest({ params: billIdParamsSchema, body: updateDraftBillSchema }),
  asyncHandler(async (req, res) => {
    const bill = await updateDraftBill(req.auth!.userId, req.params.billId!, req.body);
    res.status(200).json({ success: true, data: { bill } });
  })
);

billsRouter.post(
  '/:billId/approve-publish',
  requireRole('OWNER'),
  validateRequest({ params: billIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const bill = await approveAndPublishBill(req.auth!.userId, req.params.billId!);
    publishSyncEvent({
      targetUserIds: [String(bill.ownerId ?? req.auth!.userId), String(bill.tenantId ?? '')],
      eventType: 'bill.updated',
      entityType: 'BILL',
      entityId: String(bill.id ?? req.params.billId!)
    });
    res.status(200).json({ success: true, data: { bill } });
  })
);

billsRouter.post(
  '/:billId/cancel',
  requireRole('OWNER'),
  validateRequest({ params: billIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const bill = await cancelBill(req.auth!.userId, req.params.billId!);
    res.status(200).json({ success: true, data: { bill } });
  })
);

billsRouter.post(
  '/:billId/offline-payments',
  requireRole('TENANT'),
  validateRequest({ params: billIdParamsSchema, body: reportOfflinePaymentSchema }),
  asyncHandler(async (req, res) => {
    const report = await reportOfflinePayment(req.auth!.userId, req.params.billId!, req.body);
    res.status(201).json({ success: true, data: report });
  })
);

billsRouter.post(
  '/:billId/record-offline-payment',
  requireRole('OWNER'),
  validateRequest({ params: billIdParamsSchema, body: recordDirectOfflinePaymentSchema }),
  asyncHandler(async (req, res) => {
    const bill = await recordDirectOfflinePayment(req.auth!.userId, req.params.billId!, req.body);
    res.status(201).json({ success: true, data: { bill } });
  })
);
