import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getUserSyncStatusSnapshot, subscribeUserSyncEvents } from './sync.service.js';

export const syncRouter = Router();

syncRouter.use(requireAuth);

syncRouter.get(
  '/status',
  asyncHandler(async (req, res) => {
    const snapshot = await getUserSyncStatusSnapshot(req.auth!.userId, req.auth!.role);
    res.status(200).json({ success: true, data: snapshot });
  })
);

syncRouter.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const userId = req.auth!.userId;

  res.write(
    `event: connected\ndata: ${JSON.stringify({
      userId,
      serverTimeUtc: new Date().toISOString()
    })}\n\n`
  );

  const unsubscribe = subscribeUserSyncEvents(userId, (payload) => {
    res.write(`event: sync\ndata: ${JSON.stringify(payload)}\n\n`);
  });

  const heartbeat = setInterval(() => {
    res.write(`event: ping\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    res.end();
  });
});
