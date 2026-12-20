import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../../utils/appError.js';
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

async function logOtpDelivery(
  params: OtpDispatchParams,
  channel: 'EMAIL' | 'SMS',
  provider: string,
  status: 'SENT' | 'DEMO_SIMULATED' | 'FAILED',
  errorMessage?: string
): Promise<void> {
  if (!params.userId) return;
  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO notification_delivery_logs
      (id, recipient_user_id, channel, provider, template_key, status, error_message, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      `ndl_${crypto.randomUUID()}`,
      params.userId,
      channel,
      provider,
      `OTP_${params.purpose}`,
      status,
      errorMessage ?? null,
      status === 'FAILED' ? null : new Date().toISOString()
    ]
  });
}

async function sendResendEmailOtp(params: OtpDispatchParams): Promise<void> {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) {
    throw new ServiceUnavailableError(
      'Resend email OTP requires EMAIL_API_KEY and EMAIL_FROM.',
      'EMAIL_NOT_CONFIGURED'
    );
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.EMAIL_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [params.targetValue],
      subject: `${env.APP_NAME} Verification Code`,
      text: `Your ${env.APP_NAME} verification OTP for ${params.purpose} is ${params.code}. It expires in ${Math.round(env.OTP_TTL_SECONDS / 60)} minutes. Never share this code.`
    })
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new ServiceUnavailableError(
      `Email OTP delivery failed (${res.status}): ${bodyText.slice(0, 200)}`,
      'EMAIL_DELIVERY_FAILED'
    );
  }
}

async function sendMsg91SmsOtp(params: OtpDispatchParams): Promise<void> {
  if (!env.SMS_API_KEY || !env.SMS_TEMPLATE_ID) {
    throw new ServiceUnavailableError(
      'MSG91 SMS OTP requires SMS_API_KEY and DLT SMS_TEMPLATE_ID.',
      'SMS_NOT_CONFIGURED'
    );
  }
  const mobile = params.targetValue.replace(/^\+/, '');
  const res = await fetch('https://control.msg91.com/api/v5/otp', {
    method: 'POST',
    headers: {
      authkey: env.SMS_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      template_id: env.SMS_TEMPLATE_ID,
      mobile,
      otp: params.code,
      ...(env.SMS_SENDER_ID ? { sender: env.SMS_SENDER_ID } : {})
    })
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new ServiceUnavailableError(
      `MSG91 OTP delivery failed (${res.status}): ${bodyText.slice(0, 200)}`,
      'SMS_DELIVERY_FAILED'
    );
  }
}

async function sendTwilioSmsOtp(params: OtpDispatchParams): Promise<void> {
  if (!env.TWILIO_ACCOUNT_SID || !env.SMS_API_KEY || !env.SMS_SENDER_ID) {
    throw new ServiceUnavailableError(
      'Twilio SMS OTP requires TWILIO_ACCOUNT_SID, SMS_API_KEY (auth token), and SMS_SENDER_ID (From number).',
      'SMS_NOT_CONFIGURED'
    );
  }
  const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.SMS_API_KEY}`, 'utf8').toString('base64');
  const form = new URLSearchParams({
    To: params.targetValue,
    From: env.SMS_SENDER_ID,
    Body: `${env.APP_NAME} OTP: ${params.code}. Valid for ${Math.round(env.OTP_TTL_SECONDS / 60)} min.`
  });
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString()
    }
  );
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new ServiceUnavailableError(
      `Twilio SMS delivery failed (${res.status}): ${bodyText.slice(0, 200)}`,
      'SMS_DELIVERY_FAILED'
    );
  }
}

/**
 * Dispatches OTP via configured EMAIL (resend) or SMS (msg91, twilio) provider.
 * In non-production 'demo' mode, records DEMO_SIMULATED and never claims live delivery.
 */
export async function dispatchOtp(params: OtpDispatchParams): Promise<OtpDispatchResult> {
  const channel = params.targetType === 'EMAIL' ? 'EMAIL' : 'SMS';
  const rawProvider = params.targetType === 'EMAIL' ? env.EMAIL_PROVIDER : env.SMS_PROVIDER;
  const provider = rawProvider.trim().toLowerCase();

  if (provider === 'demo') {
    if (env.NODE_ENV === 'production') {
      throw new ServiceUnavailableError(
        `Cannot use demo ${channel} OTP provider in production.`,
        'OTP_PROVIDER_REQUIRED'
      );
    }

    await logOtpDelivery(params, channel, 'demo', 'DEMO_SIMULATED');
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

  try {
    if (channel === 'EMAIL' && provider === 'resend') {
      await sendResendEmailOtp(params);
    } else if (channel === 'SMS' && provider === 'msg91') {
      await sendMsg91SmsOtp(params);
    } else if (channel === 'SMS' && provider === 'twilio') {
      await sendTwilioSmsOtp(params);
    } else {
      throw new ServiceUnavailableError(
        `${channel} provider "${rawProvider}" is not supported or missing live credentials.`,
        'OTP_PROVIDER_NOT_CONFIGURED'
      );
    }

    await logOtpDelivery(params, channel, provider, 'SENT');
    logger.info({ channel, provider, purpose: params.purpose }, 'Live OTP dispatched');
    return { provider, status: 'SENT' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'OTP dispatch failed';
    await logOtpDelivery(params, channel, provider, 'FAILED', message);
    throw err;
  }
}
