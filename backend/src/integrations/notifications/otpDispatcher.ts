import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface OtpDispatchParams {
  userId: string | null;
  targetType: 'EMAIL' | 'PHONE';
  targetValue: string;
  purpose: string;
  code: string;
}

export interface OtpDispatchResult {
  provider: string;
  status: 'SENT' | 'DEMO_SIMULATED';
  demoCode?: string;
}

/**
 * Dispatches OTP via configured EMAIL or SMS provider.
 * In 'demo' mode, records status as DEMO_SIMULATED and never claims live delivery.
 */
export async function dispatchOtp(params: OtpDispatchParams): Promise<OtpDispatchResult> {
  const channel = params.targetType === 'EMAIL' ? 'EMAIL' : 'SMS';
  const provider = params.targetType === 'EMAIL' ? env.EMAIL_PROVIDER : env.SMS_PROVIDER;
  const db = await getDb();

  if (provider === 'demo') {
    if (env.NODE_ENV === 'production') {
      throw new Error(`Cannot use demo ${channel} OTP provider in production.`);
    }

    if (params.userId) {
      await db.execute({
        sql: `INSERT INTO notification_delivery_logs
          (id, recipient_user_id, channel, provider, template_key, status, sent_at)
          VALUES (?, ?, ?, 'demo', ?, 'DEMO_SIMULATED', ?);`,
        args: [
          `ndl_${crypto.randomUUID()}`,
          params.userId,
          channel,
          `OTP_${params.purpose}`,
          new Date().toISOString()
        ]
      });
    }

    logger.info(
      { channel, target: params.targetValue, purpose: params.purpose },
      'OTP simulated in demo mode (not delivered over live network)'
    );

    return {
      provider: 'demo',
      status: 'DEMO_SIMULATED',
      demoCode: params.code
    };
  }

  throw new Error(
    `${channel} provider "${provider}" is not yet configured with live credentials. Enable demo mode for local testing or configure provider credentials.`
  );
}
