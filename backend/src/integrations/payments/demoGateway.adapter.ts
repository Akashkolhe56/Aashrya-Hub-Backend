import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { BadRequestError } from '../../utils/appError.js';
import { timingSafeEqualHex } from '../../utils/crypto.js';
import type {
  CreateRentOrderInput,
  CreateRentOrderResult,
  ParsedWebhookEvent,
  PaymentGatewayAdapter,
  RefundInput,
  RefundResult,
  VendorOnboardingInput,
  VendorOnboardingResult
} from './types.js';

export function signDemoWebhookPayload(rawBody: Buffer | string): string {
  return crypto
    .createHmac('sha256', env.DEMO_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');
}

export class DemoGatewayAdapter implements PaymentGatewayAdapter {
  public readonly provider = 'DEMO' as const;

  async createOrUpdateVendorAccount(input: VendorOnboardingInput): Promise<VendorOnboardingResult> {
    if (env.NODE_ENV === 'production') {
      throw new Error('DemoGatewayAdapter cannot run in production.');
    }
    return {
      vendorAccountId: `demo_vendor_${input.ownerId}`,
      onboardingStatus: 'APPROVED',
      settlementStatus: 'ACTIVE',
      kycMetadata: {
        simulated: true,
        bankIfsc: input.bankIfsc,
        last4: input.bankAccountNumber.slice(-4)
      }
    };
  }

  async createRentOrder(input: CreateRentOrderInput): Promise<CreateRentOrderResult> {
    const providerOrderId = `demo_ord_${crypto.randomUUID()}`;
    const rupees = (input.amountPaise / 100).toFixed(2);
    const upiParams = new URLSearchParams({
      pa: `${input.vendorAccountId}@demo.upi`,
      pn: 'Aashrya Hub Demo Settlement',
      tr: input.orderCode,
      tn: `Rent Bill ${input.billNumber}`,
      am: rupees,
      cu: 'INR'
    });
    const upiString = `upi://pay?${upiParams.toString()}`;

    return {
      providerOrderId,
      checkoutPayload: {
        mode: 'DEMO_SIMULATED',
        channel: input.paymentChannel,
        upiIntentUri: input.paymentChannel === 'UPI_INTENT' ? upiString : undefined,
        upiQrData: input.paymentChannel === 'UPI_QR' ? upiString : undefined,
        checkoutToken: `demo_tok_${providerOrderId}`,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
      }
    };
  }

  verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | undefined>): boolean {
    const sig = headers['x-demo-signature'];
    if (!sig) return false;
    const expected = signDemoWebhookPayload(rawBody);
    return timingSafeEqualHex(sig, expected);
  }

  parseWebhookEvent(payload: Record<string, unknown>): ParsedWebhookEvent {
    const eventId = String(payload.eventId ?? '');
    const orderCode = String(payload.orderCode ?? '');
    const amountPaise = Number(payload.amountPaise ?? NaN);
    const currency = String(payload.currency ?? 'INR');
    const outcome = String(payload.eventType ?? '');

    if (!eventId || !orderCode || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      throw new BadRequestError('Invalid demo webhook payload fields', undefined, 'INVALID_WEBHOOK_PAYLOAD');
    }

    return {
      eventId,
      eventType: outcome === 'PAYMENT_PAID' ? 'PAYMENT_PAID' : outcome === 'PAYMENT_FAILED' ? 'PAYMENT_FAILED' : 'OTHER',
      orderCode,
      providerOrderId: payload.providerOrderId ? String(payload.providerOrderId) : undefined,
      providerPaymentId: payload.providerPaymentId ? String(payload.providerPaymentId) : `demo_pay_${crypto.randomBytes(4).toString('hex')}`,
      amountPaise,
      currency,
      paymentMethod: (payload.paymentMethod as ParsedWebhookEvent['paymentMethod']) ?? 'UPI_INTENT',
      feePaise: 0,
      taxPaise: 0
    };
  }

  async initiateRefund(input: RefundInput): Promise<RefundResult> {
    return {
      providerRefundId: `demo_rfnd_${crypto.randomBytes(4).toString('hex')}`,
      status: 'PROCESSED'
    };
  }
}
