import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createOrGetConversation,
  getConversationWithMessages,
  listUserConversations,
  sendConversationMessage
} from './messages.service.js';
import {
  conversationIdParamsSchema,
  createConversationSchema,
  sendMessageSchema
} from './messages.validators.js';

export const messagesRouter = Router();

messagesRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER', 'TENANT'));

messagesRouter.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    const conversations = await listUserConversations({ userId: req.auth!.userId, role: req.auth!.role });
    res.status(200).json({ success: true, data: { conversations } });
  })
);

messagesRouter.post(
  '/conversations',
  validateRequest({ body: createConversationSchema }),
  asyncHandler(async (req, res) => {
    const data = await createOrGetConversation({ userId: req.auth!.userId, role: req.auth!.role }, req.body);
    res.status(201).json({ success: true, data });
  })
);

messagesRouter.get(
  '/conversations/:conversationId',
  validateRequest({ params: conversationIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const data = await getConversationWithMessages(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.conversationId!
    );
    res.status(200).json({ success: true, data });
  })
);

messagesRouter.post(
  '/conversations/:conversationId/messages',
  validateRequest({ params: conversationIdParamsSchema, body: sendMessageSchema }),
  asyncHandler(async (req, res) => {
    const message = await sendConversationMessage(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.conversationId!,
      req.body
    );
    res.status(201).json({ success: true, data: { message } });
  })
);
