import { Router, type Request } from 'express';
import multer from 'multer';
import { env } from '../../config/env.js';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  assertUploadFilePresent,
  deletePrivateDocument,
  getDocumentAccessLogs,
  getSignedDocumentDownloadUrl,
  listDocuments,
  streamLocalSignedDocument,
  uploadPrivateDocument
} from './documents.service.js';
import {
  documentIdParamsSchema,
  listDocumentsQuerySchema,
  signedTokenParamsSchema,
  uploadDocumentBodySchema
} from './documents.validators.js';

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES
  }
});

function getMeta(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.header('user-agent') ?? null
  };
}

// Expiring HMAC-signed download route for local private storage dev/test
documentsRouter.get(
  '/signed/:token',
  validateRequest({ params: signedTokenParamsSchema }),
  asyncHandler(async (req, res) => {
    const file = await streamLocalSignedDocument(req.params.token!);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(file.buffer);
  })
);

documentsRouter.use(requireAuth, requireCsrfIfCookieAuth);

documentsRouter.post(
  '/upload',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  upload.single('file'),
  validateRequest({ body: uploadDocumentBodySchema }),
  asyncHandler(async (req, res) => {
    const file = assertUploadFilePresent(req.file);
    const doc = await uploadPrivateDocument(
      { userId: req.auth!.userId, role: req.auth!.role },
      file,
      req.body,
      getMeta(req)
    );
    res.status(201).json({ success: true, data: { document: doc } });
  })
);

documentsRouter.get(
  '/',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ query: listDocumentsQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listDocuments(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.query as never
    );
    res.status(200).json({ success: true, data: result });
  })
);

documentsRouter.get(
  '/:documentId/download-url',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: documentIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const result = await getSignedDocumentDownloadUrl(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.documentId!,
      getMeta(req)
    );
    res.status(200).json({ success: true, data: result });
  })
);

documentsRouter.get(
  '/:documentId/access-logs',
  requireRole('OWNER', 'SUPER_ADMIN'),
  validateRequest({ params: documentIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const logs = await getDocumentAccessLogs(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.documentId!
    );
    res.status(200).json({ success: true, data: { logs } });
  })
);

documentsRouter.delete(
  '/:documentId',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: documentIdParamsSchema }),
  asyncHandler(async (req, res) => {
    await deletePrivateDocument(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.documentId!,
      getMeta(req)
    );
    res.status(200).json({ success: true, data: { deleted: true } });
  })
);
